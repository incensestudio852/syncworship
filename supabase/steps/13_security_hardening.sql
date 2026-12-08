-- ============================================================================
-- Sync Worship — Step 13: Security Hardening (idempotent)
--
-- Applies the security hardening updates from setup.sql to an existing
-- Supabase project without dropping or modifying any existing data:
--   1. Pins `search_path = public` on all helper / trigger / search functions.
--   2. Requires `auth.uid() is not null`, normalises & truncates `p_name` in
--      `push_song`, and revokes `PUBLIC` execute grants on authenticated RPCs.
--   3. Restricts `storage.objects` SELECT on `share-cards` to `authenticated`
--      (the bucket remains `public = true`, so direct public card URLs still
--      work while `anon` cannot list objects), and adds `WITH CHECK` to update.
-- ============================================================================

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := now(); return new; end $$;

create or replace function public.push_song(
  p_list_id uuid, p_song_id uuid, p_name text
) returns public.live_state
language plpgsql security definer set search_path = public as $$
declare r public.live_state;
begin
  if auth.uid() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  insert into public.live_state (list_id, active_song_id, pushed_by, pushed_by_name)
  values (
    p_list_id,
    p_song_id,
    auth.uid(),
    left(coalesce(nullif(trim(p_name), ''), '未命名裝置'), 64)
  )
  on conflict (list_id) do update
    set active_song_id = excluded.active_song_id,
        pushed_by      = excluded.pushed_by,
        pushed_by_name = excluded.pushed_by_name,
        updated_at     = now()
    where public.live_state.updated_at <= now()
  returning * into r;
  return r;
end $$;
revoke all on function public.push_song(uuid, uuid, text) from public;
grant execute on function public.push_song(uuid, uuid, text) to authenticated;

create or replace function public.search_songs(q text, p_limit int default 20)
returns table (id uuid, title varchar, original_key varchar, tags text[])
language sql stable set search_path = public as $$
  with needle as (select coalesce(trim(q), '') as v)
  select s.id, s.title, s.original_key, s.tags
  from public.songs s, needle n
  where n.v = ''
     or s.title ilike '%' || n.v || '%'
     or exists (select 1 from unnest(coalesce(s.tags, '{}')) t where t ilike '%' || n.v || '%')
  order by
    case when s.title ilike n.v || '%' then 0
         when s.title ilike '%' || n.v || '%' then 1
         else 2 end,
    s.title
  limit least(coalesce(p_limit, 20), 50);
$$;
revoke all on function public.search_songs(text, int) from public;
grant execute on function public.search_songs(text, int) to authenticated;

create or replace function public.song_tags()
returns table (tag text, n bigint)
language sql stable set search_path = public as $$
  select t as tag, count(*) as n
  from public.songs s, unnest(coalesce(s.tags, '{}')) t
  where t is not null and t <> ''
  group by t
  order by count(*) desc, t
  limit 60;
$$;
revoke all on function public.song_tags() from public;
grant execute on function public.song_tags() to authenticated;

create or replace function public.bump_list_card_version()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.title       is distinct from old.title
  or new.event_date  is distinct from old.event_date
  or new.leader_name is distinct from old.leader_name
  or new.description is distinct from old.description then
    update list_shares
       set card_ver = now()
     where list_id = new.id and revoked_at is null;
  end if;
  return new;
end $$;

create or replace function public.bump_card_on_items()
returns trigger
language plpgsql
set search_path = public
as $$
declare lid uuid;
begin
  lid := coalesce(new.list_id, old.list_id);
  update list_shares set card_ver = now() where list_id = lid and revoked_at is null;
  return coalesce(new, old);
end $$;

drop policy if exists "auth update share cards" on storage.objects;
create policy "auth update share cards"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'share-cards')
  with check (bucket_id = 'share-cards');

drop policy if exists "public read share cards" on storage.objects;
create policy "public read share cards"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'share-cards');
