'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  GripVertical,
  Loader2,
  Pencil,
  Share2,
  Plus,
  Radio,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { supabase, type ListItem, type Song, type WorshipList } from '@/lib/supabase';
import { useLiveState } from '@/hooks/useLiveState';
import { useRealtimeChannel, type Channel, type ConnStatus } from '@/hooks/useRealtimeChannel';
import { useResyncToast, useToast } from '@/components/Toast';
import { prefetchSongsPages } from '@/hooks/useSongData';
import { ConnectionBanner } from '@/components/ConnectionBanner';
import { SongSearch } from '@/components/SongSearch';
import { ConfirmDelete } from '@/components/ConfirmDialogs';
import { Button, Card, Spinner } from '@/components/ui';
import { ListDetailsDialog } from '@/components/ListDetailsDialog';
import { ShareListDialog } from '@/components/ShareListDialog';
import { formatDate, relativeTime, sortItems, todayISO, weekdayZh } from '@/lib/chords';
import { saveListCache, readListCache } from '@/lib/offlineCache';
import { resolveDeviceName } from '@/lib/deviceName';
import { dynamicMid } from '@/lib/setlist';
import { SetlistRowSettings, TransitionPicker } from '@/components/SetlistSettings';

export default function ListEditorPage() {
  const router = useRouter();

  const search = useSearchParams();
  const id = search.get('id') ?? undefined;
  const { toast } = useToast();

  const [list, setList] = useState<WorshipList | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [items, setItems] = useState<ListItem[]>([]);
  const itemsRef = useRef<ListItem[]>([]);
  itemsRef.current = items;
  const [loading, setLoading] = useState(true);
  const [offlineCopy, setOfflineCopy] = useState(false);
  const [pushingId, setPushingId] = useState<string | null>(null);
  const [deleteItem, setDeleteItem] = useState<ListItem | null>(null);
  const [deleteList, setDeleteList] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cloning, setCloning] = useState(false);
  const [cacheStatus, setCacheStatus] = useState<{ cachedSongs: number; totalSongs: number } | null>(null);
  const dragIndex = useRef<number | null>(null);

  const { live, status: liveStatus, justResynced, push } = useLiveState(id);
  useResyncToast(justResynced);

  const idRef = useRef(id);
  idRef.current = id;

  const loadFromNetwork = useCallback(async () => {
    const id = idRef.current;
    if (!id) return;
    const sb = supabase();
    const [{ data: l }, { data: it }] = await Promise.all([
      sb.from('worship_lists').select('*').eq('id', id).maybeSingle(),
      sb.from('list_items').select('*, songs(*)').eq('list_id', id).order('sort_order'),
    ]);
    if (l) {
      setList(l as WorshipList);
      const rows = (it as ListItem[]) ?? [];
      setItems(sortItems(rows));
      setOfflineCopy(false);
      void saveListCache({
        list: l as WorshipList,
        items: rows,
        songs: rows.map((r) => r.songs).filter(Boolean) as Song[],
        savedAt: Date.now(),
      });
      // Warm the offline cache for every song's sheet pages.
      if (rows.length === 0) {
        setCacheStatus(null);
      } else {
        void prefetchSongsPages(rows.map((r) => r.song_id)).then((st) => {
          if (idRef.current === id) setCacheStatus(st);
        });
      }
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    // Cache-first so an offline open still renders the active list.
    const cached = await readListCache(id ?? '');
    if (cached) {
      setList(cached.list);
      setItems(sortItems(cached.items));
      setOfflineCopy(true);
    }
    try {
      await loadFromNetwork();
    } catch {
      if (!cached) toast('載入失敗，請檢查網絡。', 'error');
    }
    setLoading(false);
  }, [id, loadFromNetwork, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  // Live list_items convergence: a row update only wins if it is newer locally.
  const rowSetup = useCallback(
    (ch: Channel) => {
      ch.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'list_items', filter: `list_id=eq.${id}` },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            setItems((prev) => prev.filter((i) => i.id !== (payload.old as Partial<ListItem>).id));
            return;
          }
          const next = payload.new as ListItem;
          if (!next?.id) return;
          if (!itemsRef.current.some((i) => i.id === next.id)) {
            void supabase()
              .from('list_items')
              .select('*, songs(*)')
              .eq('id', next.id)
              .maybeSingle()
              .then(({ data }) => {
                if (data) {
                  setItems((p) =>
                    p.some((x) => x.id === (data as ListItem).id) ? p : sortItems([...p, data as ListItem]),
                  );
                }
              });
            return;
          }
          setItems((prev) => {
            const idx = prev.findIndex((i) => i.id === next.id);
            if (idx === -1) return prev;
            if (pendingPatches.current.has(next.id) || savingIdsRef.current.has(next.id)) {
              return prev;
            }
            const current = prev[idx];
            if (new Date(next.updated_at) <= new Date(current.updated_at)) return prev;
            const merged = { ...current, ...next, songs: current.songs };
            const copy = [...prev];
            copy[idx] = merged;
            return sortItems(copy);
          });
        },
      );
    },
    [id],
  );

  const { status: rowStatus } = useRealtimeChannel(`list_items:${id}`, rowSetup, {
    enabled: Boolean(id),
    resyncOnInitial: false,
    onResync: () => loadFromNetwork(),
  });

  const status = (liveStatus === 'subscribed' ? rowStatus : liveStatus) as ConnStatus;

  const addSong = async (song: { id: string; title: string }) => {
    if (!id) return;
    const nextOrder = items.length ? Math.max(...items.map((i) => i.sort_order)) + 1 : 0;

    // Carry the song's own defaults into the setlist so a leader does not retype
    // the tempo and flow for every service. service_key stays NULL, which means
    // "sing it in the original key".
    const { data: src } = await supabase()
      .from('songs')
      .select('tempo,dynamic,flow')
      .eq('id', song.id)
      .maybeSingle();
    const defaults = (src as { tempo?: number | null; dynamic?: number | null; flow?: unknown } | null) ?? {};

    const { error } = await supabase().from('list_items').insert({
      list_id: id,
      song_id: song.id,
      sort_order: nextOrder,
      tempo: defaults.tempo ?? null,
      dynamic: defaults.dynamic ?? null,
      flow: defaults.flow ?? null,
    });
    if (error) {
      toast(`加入失敗：${error.message}`, 'error');
      return;
    }
    toast(`已加入《${song.title}》`, 'success');
    void loadFromNetwork();
  };

  const [savingIds, setSavingIds] = useState<Set<string>>(() => new Set());
  const savingIdsRef = useRef<Set<string>>(new Set());
  const [justSaved, setJustSaved] = useState(false);
  const savedTimerRef = useRef<number | null>(null);
  const saveTimers = useRef<Map<string, number>>(new Map());
  const pendingPatches = useRef<Map<string, Partial<ListItem>>>(new Map());

  const markSaving = useCallback((itemId: string, active: boolean) => {
    setSavingIds((prev) => {
      if (active === prev.has(itemId)) return prev;
      const next = new Set(prev);
      if (active) next.add(itemId);
      else next.delete(itemId);
      savingIdsRef.current = next;
      return next;
    });
  }, []);

  const sanitisePatchForDb = (patch: Partial<ListItem>): Partial<ListItem> => {
    const clean = { ...patch };
    if ('tempo' in clean && clean.tempo !== null && clean.tempo !== undefined) {
      if (!Number.isFinite(clean.tempo) || clean.tempo < 20 || clean.tempo > 300) {
        delete clean.tempo;
      }
    }
    if ('dynamic' in clean && clean.dynamic !== null && clean.dynamic !== undefined) {
      const mid = dynamicMid(clean.dynamic);
      if (mid === null || mid < 1 || mid > 10) {
        delete clean.dynamic;
      }
    }
    if ('sort_order' in clean && clean.sort_order !== null && clean.sort_order !== undefined) {
      if (!Number.isFinite(clean.sort_order) || clean.sort_order < 0) {
        delete clean.sort_order;
      }
    }
    return clean;
  };

  const flushPendingPatches = useCallback(async () => {
    const timers = saveTimers.current;
    const patches = pendingPatches.current;
    for (const timer of timers.values()) {
      window.clearTimeout(timer);
    }
    timers.clear();
    const entries = Array.from(patches.entries());
    patches.clear();
    if (!entries.length) return;
    await Promise.all(
      entries.map(async ([itemId, patch]) => {
        const clean = sanitisePatchForDb(patch);
        if (!Object.keys(clean).length) return;
        const { error } = await supabase().from('list_items').update(clean).eq('id', itemId);
        if (error && process.env.NODE_ENV !== 'production') {
          console.warn('Flush pending patch failed:', error.message);
        }
        markSaving(itemId, false);
      }),
    );
  }, [markSaving]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
      void flushPendingPatches();
    };
  }, [flushPendingPatches]);

  /**
   * Write any per-item setting.
   *
   * The UI updates immediately, then the row is written after a short pause so
   * dragging the dynamic slider or typing a tempo does not fire a request per
   * keystroke. A timer per item id means editing two rows at once still saves
   * both, and merging pending patches ensures an earlier change is never dropped.
   */
  const updateItem = (item: ListItem, patch: Partial<ListItem>) => {
    setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, ...patch } : i)));

    const merged = { ...(pendingPatches.current.get(item.id) ?? {}), ...patch };
    pendingPatches.current.set(item.id, merged);

    const existing = saveTimers.current.get(item.id);
    if (existing) window.clearTimeout(existing);
    markSaving(item.id, true);
    setJustSaved(false);

    const timer = window.setTimeout(async () => {
      const toSave = pendingPatches.current.get(item.id) ?? {};
      pendingPatches.current.delete(item.id);
      saveTimers.current.delete(item.id);
      const clean = sanitisePatchForDb(toSave);
      if (!Object.keys(clean).length) {
        markSaving(item.id, false);
        return;
      }
      const { data, error } = await supabase()
        .from('list_items')
        .update(clean)
        .eq('id', item.id)
        .select('updated_at')
        .maybeSingle();
      markSaving(item.id, false);
      if (error) {
        // "Could not find the 'flow' column ... in the schema cache" means the
        // database predates this feature. Say that plainly instead of surfacing
        // PostgREST's schema-cache wording, which reads like a bug in the app.
        const missing = error.message.match(/'([a-z_]+)' column/);
        toast(
          missing
            ? `資料庫尚未更新（缺少「${missing[1]}」欄位）。請先執行 supabase/steps/08_setlist_settings.sql 與 09_flow_rows.sql。`
            : `儲存失敗：${error.message}`,
          'error',
        );
        void loadFromNetwork();
        return;
      }
      if (data && typeof (data as { updated_at?: unknown }).updated_at === 'string') {
        const serverUpdatedAt = (data as { updated_at: string }).updated_at;
        setItems((prev) =>
          prev.map((i) => (i.id === item.id ? { ...i, updated_at: serverUpdatedAt } : i)),
        );
      }
      setJustSaved(true);
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = window.setTimeout(() => setJustSaved(false), 2000);
    }, 450);
    saveTimers.current.set(item.id, timer);
  };

  const removeItem = async () => {
    if (!deleteItem) return;
    setBusy(true);
    const { error } = await supabase().from('list_items').delete().eq('id', deleteItem.id);
    setBusy(false);
    if (error) {
      toast(`移除失敗：${error.message}`, 'error');
      return;
    }
    setItems((prev) => prev.filter((i) => i.id !== deleteItem.id));
    setDeleteItem(null);
  };

  const removeList = async () => {
    if (!id) return;
    setBusy(true);
    const { error } = await supabase().from('worship_lists').delete().eq('id', id);
    setBusy(false);
    if (error) {
      toast(`刪除失敗：${error.message}`, 'error');
      return;
    }
    toast('已刪除清單', 'success');
    router.replace('/');
  };

  const cloneList = async () => {
    if (!list || cloning) return;
    setCloning(true);
    const { data: created, error: createErr } = await supabase()
      .from('worship_lists')
      .insert({
        title: `${list.title}（副本）`,
        event_date: todayISO(),
        leader_name: list.leader_name,
        description: list.description,
      })
      .select('id')
      .single();
    if (createErr || !created) {
      setCloning(false);
      toast(`複製失敗：${createErr?.message ?? '未知錯誤'}`, 'error');
      return;
    }
    const newId = (created as { id: string }).id;
    if (items.length) {
      const { error: itemsErr } = await supabase()
        .from('list_items')
        .insert(
          items.map((it, idx) => ({
            list_id: newId,
            song_id: it.song_id,
            selected_key: it.selected_key,
            service_key: it.service_key ?? null,
            tempo: it.tempo ?? null,
            transition: it.transition ?? null,
            transition_note: it.transition_note ?? null,
            dynamic: it.dynamic ?? null,
            flow: it.flow ?? null,
            sort_order: idx,
            notes: it.notes ?? null,
          })),
        );
      if (itemsErr) {
        setCloning(false);
        toast(`複製歌曲項目失敗：${itemsErr.message}`, 'error');
        router.push(`/lists/?id=${newId}`);
        return;
      }
    }
    setCloning(false);
    toast('已複製清單', 'success');
    router.push(`/lists/?id=${newId}`);
  };

  const persistOrder = async (ordered: ListItem[]) => {
    // Each row write touches updated_at -> LWW convergence for reordering.
    const results = await Promise.all(
      ordered.map((item, index) =>
        item.sort_order === index
          ? Promise.resolve({ error: null })
          : supabase().from('list_items').update({ sort_order: index }).eq('id', item.id),
      ),
    );
    const failed = results.find((r) => r.error);
    if (failed?.error) {
      toast(`排序儲存失敗：${failed.error.message}`, 'error');
      void loadFromNetwork();
      return;
    }
    setItems(ordered.map((item, index) => ({ ...item, sort_order: index })));
  };

  const onDrop = (index: number) => {
    const from = dragIndex.current;
    dragIndex.current = null;
    if (from == null || from === index) return;
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(index, 0, moved);
    void persistOrder(next);
  };

  const moveBy = (index: number, delta: number) => {
    const j = index + delta;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[index], next[j]] = [next[j], next[index]];
    void persistOrder(next);
  };

  const doPush = async (item: ListItem) => {
    const name = resolveDeviceName();
    setPushingId(item.id);
    const { error } = await push(item.song_id, name, item.id);
    setPushingId(null);
    if (error) {
      toast(error, 'error');
      return;
    }
    toast(`已推送《${item.songs?.title ?? ''}》到台上`, 'success');
  };

  if (loading && !list) {
    return (
      <div className="flex items-center gap-2 py-12 text-sm text-[var(--muted-fg)]">
        <Spinner /> 載入中…
      </div>
    );
  }

  if (!list) {
    return (
      <div className="py-12 text-center">
        <p className="font-medium">找不到這個清單</p>
        <p className="mt-1 text-sm text-[var(--muted-fg)]">可能已被刪除（超過 3 個月的清單會自動刪除）。</p>
        <Link href="/" className="mt-3 inline-block text-sm text-[var(--accent)] underline">
          回清單列表
        </Link>
      </div>
    );
  }

  const liveItem =
    (live?.active_item_id ? items.find((i) => i.id === live.active_item_id) : undefined) ??
    items.find((i) => i.song_id === live?.active_song_id);

  return (
    <div className="space-y-4 pb-24">
      <ConnectionBanner status={status} />

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            href="/"
            className="inline-flex min-h-[36px] items-center gap-1 text-xs text-[var(--muted-fg)] hover:text-[var(--fg)]"
          >
            <ArrowLeft size={13} /> 所有清單
          </Link>
          <div className="mt-1 flex items-start gap-1.5">
            <h1 className="min-w-0 truncate text-xl font-semibold tracking-tight">{list.title}</h1>
            <button
              onClick={() => setDetailsOpen(true)}
              aria-label="編輯清單資料"
              title="編輯名稱、日期、主領與說明"
              className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-[var(--muted-fg)] hover:bg-[var(--soft)] hover:text-[var(--accent)]"
            >
              <Pencil size={13} />
            </button>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            onClick={() => setShareOpen(true)}
            aria-label="分享清單"
            title="分享清單"
            className="grid h-9 w-9 place-items-center rounded-lg border border-[var(--border)] text-[var(--muted-fg)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            <Share2 size={15} />
          </button>
          <Button
            variant="primary"
            onClick={() => {
              void flushPendingPatches().finally(() => {
                router.push(`/stage/?id=${list.id}`);
              });
            }}
          >
            <Radio size={15} /> 開啟舞台模式
          </Button>
        </div>
      </div>

      {/* Meta line and description share one full-width block below the header
          row. Beside the buttons they were confined to the left column and
          wrapped at roughly half the usable width. Kept in the same block, and
          one size up, so the two read as one paragraph of list details. */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] text-[var(--muted-fg)]">
          <span>
            {formatDate(list.event_date)} · {weekdayZh(list.event_date)}
            {list.leader_name ? ` · 主領：${list.leader_name}` : ''}
            {offlineCopy ? ' · 離線快取' : ''}
          </span>
          {cacheStatus && cacheStatus.totalSongs > 0 ? (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs tabular-nums ${
                cacheStatus.cachedSongs === cacheStatus.totalSongs
                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                  : 'bg-[var(--soft)] text-[var(--muted-fg)]'
              }`}
            >
              {cacheStatus.cachedSongs === cacheStatus.totalSongs ? <Check size={12} /> : null}
              快取 {cacheStatus.cachedSongs}/{cacheStatus.totalSongs}
            </span>
          ) : null}
          {savingIds.size > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--soft)] px-2 py-0.5 text-xs">
              儲存中…
            </span>
          ) : justSaved ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-xs text-emerald-700 dark:text-emerald-400">
              <Check size={12} /> 已儲存
            </span>
          ) : null}
        </div>
        {list.description ? (
          <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-[var(--muted-fg)]">
            {list.description}
          </p>
        ) : null}
      </div>

      {liveItem ? (
        <Card className="flex items-center gap-2 border-[var(--live)]/30 bg-[var(--live-soft)] px-3 py-2">
          <Radio size={14} className="shrink-0 animate-pulse text-[var(--live)]" />
          <p className="min-w-0 flex-1 truncate text-sm">
            <span className="text-[var(--live)]/80">Live：</span>
            <span className="font-medium">{liveItem.songs?.title}</span>
          </p>
          <span className="shrink-0 text-[11px] text-[var(--live)]/70">
            {live?.pushed_by_name ? `由 ${live.pushed_by_name} 推送 · ` : ''}
            {relativeTime(live?.updated_at)}
          </span>
        </Card>
      ) : null}

      <SongSearch onPick={(s) => void addSong(s)} placeholder="搜尋並加入詩歌…" />

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border)] px-4 py-12 text-center">
          <p className="text-sm font-medium">清單是空的</p>
          <p className="mt-1 text-xs text-[var(--muted-fg)]">用上面的搜尋框加入詩歌。</p>
        </div>
      ) : (
        <ol className="space-y-2">
          {items.map((item, index) => {
            const isLive = live?.active_item_id
              ? item.id === live.active_item_id
              : live?.active_song_id === item.song_id;
            return (
              <Fragment key={item.id}>
              <li
                draggable
                onDragStart={() => {
                  dragIndex.current = index;
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => onDrop(index)}
                className={`group flex items-start gap-2 rounded-2xl border px-2 py-2.5 transition-colors ${
                  isLive
                    ? 'border-[var(--live)]/40 bg-[var(--live-soft)]'
                    : 'border-[var(--border)] bg-[var(--card)] hover:bg-[var(--hover)]'
                }`}
              >
                <div className="flex w-8 shrink-0 flex-col items-center justify-center self-stretch text-[var(--muted-fg)]">
                  <button
                    type="button"
                    onClick={() => moveBy(index, -1)}
                    disabled={index === 0}
                    aria-label={`上移第 ${index + 1} 首`}
                    className="grid h-6 w-8 place-items-center rounded hover:bg-[var(--soft)] hover:text-[var(--accent)] disabled:opacity-25"
                  >
                    <ChevronUp size={13} />
                  </button>
                  <div
                    className="flex cursor-grab items-center justify-center py-0.5 active:cursor-grabbing"
                    title="拖曳排序"
                  >
                    <GripVertical
                      size={12}
                      className="hidden opacity-50 transition-opacity group-hover:opacity-100 [@media(hover:hover)]:block"
                    />
                    <span className="font-mono text-xs leading-none tabular-nums [@media(hover:hover)]:hidden">
                      {index + 1}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => moveBy(index, 1)}
                    disabled={index === items.length - 1}
                    aria-label={`下移第 ${index + 1} 首`}
                    className="grid h-6 w-8 place-items-center rounded hover:bg-[var(--soft)] hover:text-[var(--accent)] disabled:opacity-25"
                  >
                    <ChevronDown size={13} />
                  </button>
                  <span className="hidden font-mono text-xs leading-none tabular-nums opacity-70 [@media(hover:hover)]:block">
                    {index + 1}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-[15px] font-medium">{item.songs?.title ?? '（已刪除）'}</p>
                    {isLive ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--live)] px-2 py-0.5 text-xs font-semibold text-white">
                        <span className="h-1.5 w-1.5 rounded-full bg-white" />
                        Live
                      </span>
                    ) : null}
                    {/* Quick jump to the song's edit page — fixing a title or
                        typo shouldn't require going back to the library. */}
                    {item.song_id ? (
                      <Link
                        href={`/songs/detail/?id=${item.song_id}`}
                        aria-label={`編輯《${item.songs?.title ?? ''}》`}
                        title="編輯這首詩歌"
                        className="grid h-9 w-8 shrink-0 place-items-center rounded text-[var(--muted-fg)] transition-opacity hover:text-[var(--accent)] focus-visible:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
                      >
                        <Pencil size={11} />
                      </Link>
                    ) : null}
                  </div>
                  <SetlistRowSettings
                    item={item}
                    saving={savingIds.has(item.id)}
                    onChange={(patch) => updateItem(item, patch)}
                  />
                </div>

                {/* Actions sit in a narrow TOP-ALIGNED column so the row's
                    remaining width belongs to the flow editor below it. On
                    phones the label stacks under the icon to keep the column
                    ~56px rather than ~90px. */}
                <div className="flex shrink-0 flex-col items-center gap-1 self-start">
                  <Button
                    variant="secondary"
                    size="sm"
                    className={`!flex-col !gap-0.5 !px-2 !py-1.5 sm:!flex-row sm:!gap-1.5 sm:!px-2.5 ${
                      isLive ? '!border-[var(--live)]/40 !bg-transparent !text-[var(--live)]' : '!text-[var(--accent)]'
                    }`}
                    disabled={pushingId === item.id || status === 'offline'}
                    onClick={() => void doPush(item)}
                    aria-label="推送上台"
                  >
                    {pushingId === item.id ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Radio size={14} />
                    )}
                    <span className="text-xs leading-none sm:text-[13px]">推送</span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="!h-8 !w-9 !px-0 text-[var(--muted-fg)]"
                    onClick={() => setDeleteItem(item)}
                    aria-label="移除"
                  >
                    <Trash2 size={13} />
                  </Button>
                </div>
              </li>
              {/* Gap between songs: the transition belongs to the pair, so it
                  renders after the row rather than inside it. */}
              {index < items.length - 1 ? (
                <li className="flex justify-center py-0.5 pl-7">
                  <TransitionPicker
                    value={item.transition ?? null}
                    note={item.transition_note ?? null}
                    onChange={(transition, note) =>
                      updateItem(item, { transition, transition_note: note })
                    }
                  />
                </li>
              ) : null}
              </Fragment>
          );
        })}
        </ol>
      )}

      {/* footer actions */}
      <div className="space-y-3 pt-2">

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" onClick={() => void loadFromNetwork()}>
              <RefreshCw size={13} /> 重新整理
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void cloneList()} disabled={cloning}>
              {cloning ? <Loader2 size={13} className="animate-spin" /> : <Copy size={13} />}
              複製清單
            </Button>
          </div>
          <Button variant="ghost" size="sm" className="text-rose-500" onClick={() => setDeleteList(true)}>
            <Trash2 size={13} /> 刪除此清單
          </Button>
        </div>
      </div>

      {list ? (
        <>
          <ListDetailsDialog
            open={detailsOpen}
            list={list}
            onClose={() => setDetailsOpen(false)}
            onSaved={(patch) => setList((cur) => (cur ? { ...cur, ...patch } : cur))}
          />
          <ShareListDialog
            open={shareOpen}
            listId={list.id}
            listTitle={list.title}
            eventDate={list.event_date}
            onClose={() => setShareOpen(false)}
          />
        </>
      ) : null}

      <ConfirmDelete
        open={Boolean(deleteItem)}
        title={`從清單移除《${deleteItem?.songs?.title ?? ''}》？`}
        body="詩歌與樂譜仍會保留在詩歌庫。"
        confirmLabel="移除"
        busy={busy}
        onCancel={() => setDeleteItem(null)}
        onConfirm={() => void removeItem()}
      />

      <ConfirmDelete
        open={deleteList}
        title={`刪除清單「${list.title}」？`}
        body="清單內的詩歌與樂譜不會被刪除。"
        busy={busy}
        onCancel={() => setDeleteList(false)}
        onConfirm={() => void removeList()}
      />
    </div>
  );
}
