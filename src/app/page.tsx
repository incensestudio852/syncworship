'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CalendarDays, Plus, Radio, Trash2, Users } from 'lucide-react';
import { Button, Card, EmptyState, Field, Input, Label, Spinner } from '@/components/ui';
import { ConfirmDelete } from '@/components/ConfirmDialogs';
import { useToast } from '@/components/Toast';
import { supabase, type ListItem, type WorshipList } from '@/lib/supabase';
import { todayISO, weekdayZh } from '@/lib/chords';

type Row = WorshipList & { item_count: number; live_song: string | null };

export default function ListsPage() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [toDelete, setToDelete] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();

  const load = useCallback(async () => {
    const sb = supabase();
    const { data: lists, error: err } = await sb
      .from('worship_lists')
      .select('*')
      .order('event_date', { ascending: false });
    if (err) {
      setError(err.message);
      setRows([]);
      return;
    }
    const all = (lists as WorshipList[]) ?? [];
    const ids = all.map((l) => l.id);

    let items: ListItem[] = [];
    let live: { list_id: string; active_song_id: string | null }[] = [];
    if (ids.length) {
      const [it, lv] = await Promise.all([
        sb.from('list_items').select('list_id, song_id').in('list_id', ids),
        sb.from('live_state').select('list_id, active_song_id').in('list_id', ids),
      ]);
      items = (it.data as ListItem[]) ?? [];
      live = (lv.data as { list_id: string; active_song_id: string | null }[]) ?? [];
    }

    const counts = new Map<string, number>();
    items.forEach((i) => counts.set(i.list_id, (counts.get(i.list_id) ?? 0) + 1));
    const liveByList = new Map(live.filter((l) => l.active_song_id).map((l) => [l.list_id, l.active_song_id!]));

    // live song titles
    const liveIds = Array.from(new Set(liveByList.values()));
    const titles = new Map<string, string>();
    if (liveIds.length) {
      const { data: songs } = await sb.from('songs').select('id, title').in('id', liveIds);
      (songs ?? []).forEach((s: { id: string; title: string }) => titles.set(s.id, s.title));
    }

    setRows(
      all.map((l) => ({
        ...l,
        item_count: counts.get(l.id) ?? 0,
        live_song: liveByList.has(l.id) ? titles.get(liveByList.get(l.id)!) ?? null : null,
      })),
    );
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const { spot, upcomingRest, past } = useMemo(() => {
    const today = todayISO();
    const list = rows ?? [];
    const up = list
      .filter((r) => r.event_date >= today)
      .sort((a, b) => a.event_date.localeCompare(b.event_date));
    const featured = up.find((r) => Boolean(r.live_song)) ?? up[0] ?? null;
    const rest = featured ? up.filter((r) => r.id !== featured.id) : up;
    const pa = list.filter((r) => r.event_date < today);
    return { spot: featured, upcomingRest: rest, past: pa };
  }, [rows]);

  const remove = async () => {
    if (!toDelete) return;
    setBusy(true);
    const { error: err } = await supabase().from('worship_lists').delete().eq('id', toDelete.id);
    setBusy(false);
    if (err) {
      toast(`刪除失敗：${err.message}`, 'error');
      return;
    }
    setToDelete(null);
    toast('已刪除清單', 'success');
    void load();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">敬拜清單</h1>
        <Button variant="primary" onClick={() => setCreating(true)}>
          <Plus size={16} /> 新增清單
        </Button>
      </div>

      {rows === null ? (
        <div className="flex items-center gap-2 py-10 text-sm text-[var(--muted-fg)]">
          <Spinner /> 載入中…
        </div>
      ) : error ? (
        <Card className="p-4 text-sm text-rose-500">載入失敗：{error}</Card>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<CalendarDays size={26} />}
          title="還沒有敬拜清單"
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button variant="primary" onClick={() => setCreating(true)}>
                <Plus size={16} /> 新增清單
              </Button>
              <Link href="/songs/">
                <Button variant="secondary">前往詩歌庫</Button>
              </Link>
            </div>
          }
        />
      ) : (
        <>
          {spot ? (
            <section className="space-y-2.5">
              <SpotlightListCard row={spot} onDelete={() => setToDelete(spot)} />
              {upcomingRest.length ? (
                <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)] divide-y divide-[var(--border)]">
                  {upcomingRest.map((r) => (
                    <ListRow key={r.id} row={r} onDelete={() => setToDelete(r)} />
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}

          {past.length ? (
            <section className="space-y-2">
              <h2 className="text-sm font-medium text-[var(--muted-fg)]">過往</h2>
              <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)] divide-y divide-[var(--border)]">
                {past.map((r) => (
                  <ListRow key={r.id} row={r} muted onDelete={() => setToDelete(r)} />
                ))}
              </div>
            </section>
          ) : null}
        </>
      )}

      <CreateListModal
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(id) => {
          setCreating(false);
          router.push(`/lists/?id=${id}`);
        }}
      />

      <ConfirmDelete
        open={Boolean(toDelete)}
        title={`刪除清單「${toDelete?.title ?? ''}」？`}
        body="清單內的詩歌與樂譜不會被刪除，只有這份清單會消失。"
        busy={busy}
        onCancel={() => setToDelete(null)}
        onConfirm={() => void remove()}
      />
    </div>
  );
}

function SpotlightListCard({ row, onDelete }: { row: Row; onDelete: () => void }) {
  const month = Number(row.event_date.slice(5, 7));
  const day = Number(row.event_date.slice(8, 10));
  const meta = [
    weekdayZh(row.event_date),
    `${row.item_count} 首`,
    row.leader_name ? row.leader_name : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-3.5">
        <div className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-[var(--accent-soft)] text-center leading-none">
          <span className="text-xs text-[var(--muted-fg)]">{month}月</span>
          <span className="mt-0.5 text-xl font-semibold tabular-nums text-[var(--accent)]">{day}</span>
        </div>

        <Link href={`/lists/?id=${row.id}`} className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold tracking-tight">{row.title}</p>
          <p className="mt-0.5 truncate text-[13px] text-[var(--muted-fg)] tabular-nums">{meta}</p>
          {row.live_song ? (
            <p className="mt-1 flex items-center gap-1.5 text-[13px] font-medium text-[var(--live)]">
              <Radio size={13} className="shrink-0 animate-pulse" />
              <span className="truncate">{row.live_song}</span>
            </p>
          ) : null}
        </Link>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <Link href={`/stage/?id=${row.id}`} className="flex-1 sm:flex-initial">
          <Button variant="primary" className="w-full sm:w-auto">
            <Radio size={15} /> 進入舞台
          </Button>
        </Link>
        <Link href={`/lists/?id=${row.id}`}>
          <Button variant="secondary">編輯</Button>
        </Link>
        <button
          type="button"
          onClick={onDelete}
          aria-label="刪除清單"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-[var(--muted-fg)] transition-colors hover:bg-[var(--soft)] hover:text-rose-500"
        >
          <Trash2 size={16} />
        </button>
      </div>
    </div>
  );
}

function ListRow({
  row,
  muted,
  onDelete,
}: {
  row: Row;
  muted?: boolean;
  onDelete: () => void;
}) {
  const month = Number(row.event_date.slice(5, 7));
  const day = Number(row.event_date.slice(8, 10));
  const meta = [
    weekdayZh(row.event_date),
    `${row.item_count} 首`,
    row.leader_name ? row.leader_name : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      className={`group flex items-center gap-3 px-3.5 py-3 transition-colors hover:bg-[var(--hover)] ${
        muted ? 'opacity-80' : ''
      }`}
    >
      <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[var(--accent-soft)] text-center leading-none">
        <span className="text-xs text-[var(--muted-fg)]">{month}月</span>
        <span className="mt-0.5 text-base font-semibold tabular-nums text-[var(--accent)]">{day}</span>
      </div>

      <Link href={`/lists/?id=${row.id}`} className="min-w-0 flex-1">
        <p className="truncate font-medium">{row.title}</p>
        <p className="mt-0.5 truncate text-[13px] text-[var(--muted-fg)] tabular-nums">{meta}</p>
        {row.live_song ? (
          <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-[var(--live)]">
            <Radio size={12} className="shrink-0 animate-pulse" />
            <span className="truncate">{row.live_song}</span>
          </p>
        ) : null}
      </Link>

      <div className="flex shrink-0 items-center gap-1.5">
        <Link
          href={`/stage/?id=${row.id}`}
          className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[13px] font-medium text-[var(--fg)] transition-colors hover:border-[var(--accent)]/50 hover:bg-[var(--soft)]"
        >
          <Radio size={14} />
          <span>舞台</span>
        </Link>
        <button
          type="button"
          onClick={onDelete}
          aria-label="刪除清單"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[var(--muted-fg)] transition-colors hover:bg-[var(--soft)] hover:text-rose-500"
        >
          <Trash2 size={15} />
        </button>
      </div>
    </div>
  );
}

function CreateListModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(todayISO());
  const [leader, setLeader] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    if (open) {
      setTitle('');
      setDate(todayISO());
      setLeader('');
      setError(null);
    }
  }, [open]);

  if (!open) return null;

  const save = async () => {
    if (!title.trim()) {
      setError('請輸入清單名稱');
      return;
    }
    setBusy(true);
    const { data, error: err } = await supabase()
      .from('worship_lists')
      .insert({ title: title.trim(), event_date: date, leader_name: leader.trim() || null })
      .select('id')
      .single();
    setBusy(false);
    if (err || !data) {
      setError(`建立失敗：${err?.message ?? '未知錯誤'}`);
      return;
    }
    toast('已建立清單', 'success');
    onCreated((data as { id: string }).id);
  };

  return (
    <div
      className="fixed inset-0 z-[140] grid place-items-center bg-black/50 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5">
        <h2 className="mb-4 flex items-center gap-2 text-base font-semibold">
          <Users size={16} /> 新增敬拜清單
        </h2>
        <div className="space-y-3">
          <Field label="清單名稱" required>
            <Input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：主日崇拜"
            />
          </Field>
          <Field label="聚會日期" required>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <div>
            <Label>帶領人（選填）</Label>
            <Input value={leader} onChange={(e) => setLeader(e.target.value)} placeholder="姓名" />
          </div>
          {error ? <p className="text-sm text-rose-500">{error}</p> : null}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            取消
          </Button>
          <Button variant="primary" onClick={() => void save()} disabled={busy}>
            {busy ? '建立中…' : '建立'}
          </Button>
        </div>
      </div>
    </div>
  );
}
