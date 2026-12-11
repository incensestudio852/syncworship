-- ============================================================================
-- Sync Worship — Step 14: Exact Setlist Occurrence Targeting (idempotent)
--
-- Lets remote devices jump to the exact list_items row when the same song
-- appears more than once in a setlist (e.g. Opening + Reprise in another key).
-- Non-destructive and backwards-compatible (existing rows stay intact; older
-- 3-arg callers still work via default NULL).
-- ============================================================================

alter table public.live_state
  add column if not exists active_item_id uuid references public.list_items(id) on delete set null;

drop function if exists public.push_song(uuid, uuid, text);

create or replace function public.push_song(
  p_list_id uuid,
  p_song_id uuid,
  p_name text,
  p_item_id uuid default null
) returns public.live_state
language plpgsql security definer set search_path = public as $$
declare r public.live_state;
begin
  if auth.uid() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  insert into public.live_state (list_id, active_song_id, active_item_id, pushed_by, pushed_by_name)
  values (
    p_list_id,
    p_song_id,
    p_item_id,
    auth.uid(),
    left(coalesce(nullif(trim(p_name), ''), '未命名裝置'), 64)
  )
  on conflict (list_id) do update
    set active_song_id = excluded.active_song_id,
        active_item_id = excluded.active_item_id,
        pushed_by      = excluded.pushed_by,
        pushed_by_name = excluded.pushed_by_name,
        updated_at     = now()
    where public.live_state.updated_at <= now()
  returning * into r;
  return r;
end $$;

revoke all on function public.push_song(uuid, uuid, text, uuid) from public;
grant execute on function public.push_song(uuid, uuid, text, uuid) to authenticated;
