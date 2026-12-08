'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  FileImage,
  FileText,
  Loader2,
  EyeOff,
  ListMusic,
  Maximize2,
  Minimize2,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  X,
  Radio,
  Sun,
  WifiOff,
} from 'lucide-react';
import { supabase, type ListItem, type WorshipList } from '@/lib/supabase';
import { useLiveState } from '@/hooks/useLiveState';
import { useSongSheets, prefetchSongPages } from '@/hooks/useSongData';
import { useRealtimeChannel, type Channel, type ConnStatus } from '@/hooks/useRealtimeChannel';
import { useWakeLock } from '@/hooks/useWakeLock';
import { useDarkMode } from '@/hooks/useDarkMode';
import { useResyncToast, useToast } from '@/components/Toast';
import { SheetViewer } from '@/components/SheetViewer';
import { ChordLyrics } from '@/components/ChordLyrics';
import { readListCache, saveListCache } from '@/lib/offlineCache';
import { getDeviceName, fallbackDeviceName } from '@/lib/deviceName';
import { hasChords, relativeTime, sortItems } from '@/lib/chords';
import { Button } from '@/components/ui';
import { IncomingPushBanner } from '@/components/IncomingPushBanner';
import { StageMetricsPill } from '@/components/StageMetricsPill';
import { StageMetricsPanel } from '@/components/StageMetricsPanel';
import { keyDistance, listKey, transposeKey, transposeLyrics } from '@/lib/transpose';
import { transitionLabel } from '@/lib/setlist';

type View = 'sheet' | 'lyrics';

export default function StagePage() {
  const search = useSearchParams();
  const listId = search.get('id') ?? undefined;
  const { toast } = useToast();
  const { dark, toggle: toggleDark } = useDarkMode();
  const { isHeld } = useWakeLock(true);

  const [list, setList] = useState<WorshipList | null>(null);
  const [items, setItems] = useState<ListItem[]>([]);
  const [index, setIndex] = useState(0);
  const [manual, setManual] = useState(false);
  const [view, setView] = useState<View>('sheet');
  /** True once the user taps the lyrics/sheet toggle for the current song. */
  const [viewChosen, setViewChosen] = useState(false);
  const [showChords, setShowChords] = useState(true);
  const [offset, setOffset] = useState(0);
  const [lyricFont, setLyricFont] = useState<number | null>(null);
  const [showPushBadge, setShowPushBadge] = useState(false);
  const [metricsHidden, setMetricsHidden] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [showList, setShowList] = useState(false);

  /**
   * Desktop can collapse the metrics rail to give the sheet the full width.
   * Remembered per device: a stage tablet that wants the sheet wide should stay
   * wide across reloads, while the same account on a laptop may prefer the rail.
   */
  const [railOpen, setRailOpen] = useState(true);
  useEffect(() => {
    try {
      const v = localStorage.getItem('worship_rail_open');
      if (v !== null) setRailOpen(v === '1');
    } catch {
      /* storage blocked — keep the default */
    }
  }, []);
  const setRail = (open: boolean) => {
    setRailOpen(open);
    try {
      localStorage.setItem('worship_rail_open', open ? '1' : '0');
    } catch {
      /* ignore */
    }
  };
  useEffect(() => {
    try {
      const raw = localStorage.getItem('worship_lyric_font');
      if (raw !== null) {
        const n = Number(raw);
        if (Number.isFinite(n)) setLyricFont(Math.min(28, Math.max(14, n)));
      }
    } catch {
      /* ignore */
    }
  }, []);
  const stepLyricFont = (delta: number, currentSize: number) => {
    const next = Math.min(28, Math.max(14, currentSize + delta));
    setLyricFont(next);
    try {
      localStorage.setItem('worship_lyric_font', String(next));
    } catch {
      /* ignore */
    }
  };
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isWide, setIsWide] = useState(true);
  const [pageInfo, setPageInfo] = useState({ index: 0, total: 0 });
  const [missing, setMissing] = useState(false);
  const [pushingId, setPushingId] = useState<string | null>(null);

  const { live, status: liveStatus, justResynced, push } = useLiveState(listId);
  useResyncToast(justResynced);

  useEffect(() => {
    if (!live?.updated_at) {
      setShowPushBadge(false);
      return;
    }
    setShowPushBadge(true);
    const t = window.setTimeout(() => setShowPushBadge(false), 6000);
    return () => window.clearTimeout(t);
  }, [live?.updated_at]);

  // ---------------- data ----------------
  const listIdRef = useRef(listId);
  listIdRef.current = listId;

  const loadNetwork = useCallback(async () => {
    const listId = listIdRef.current;
    if (!listId) return;
    const sb = supabase();
    const [{ data: l }, { data: it }] = await Promise.all([
      sb.from('worship_lists').select('*').eq('id', listId).maybeSingle(),
      sb.from('list_items').select('*, songs(*)').eq('list_id', listId).order('sort_order'),
    ]);
    if (l) setList(l as WorshipList);
    else if (!it) setMissing(true);
    if (it) {
      const rows = sortItems(it as ListItem[]);
      setItems(rows);
      if (l) {
        void saveListCache({
          list: l as WorshipList,
          items: rows,
          songs: rows.map((r) => r.songs).filter(Boolean) as never,
          savedAt: Date.now(),
        });
      }
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const cached = await readListCache(listId ?? '');
      if (alive && cached) {
        setList(cached.list);
        setItems(sortItems(cached.items));
      }
      try {
        await loadNetwork();
      } catch {
        /* offline: the cache stays on screen */
      }
    })();
    return () => {
      alive = false;
    };
  }, [listId, loadNetwork]);

  const onRow = useCallback(
    (ch: Channel) => {
      ch.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'list_items', filter: `list_id=eq.${listId}` },
        () => void loadNetwork(),
      );
    },
    [listId, loadNetwork],
  );

  const { status: rowStatus } = useRealtimeChannel(`stage_items:${listId}`, onRow, {
    enabled: Boolean(listId),
    resyncOnInitial: false,
    onResync: loadNetwork,
  });
  const status = (liveStatus === 'subscribed' ? rowStatus : liveStatus) as ConnStatus;

  /**
   * Push a song to every device from the stage sidebar.
   * The list editor already has this action; doing it here means the leader
   * never has to leave the stage mid-set to change what the team sees.
   */
  /** Push a song to every device from the stage sidebar. */
  const pushSong = useCallback(
    async (songId: string) => {
      if (!songId || status === 'offline') return;
      const item = items.find((i) => i.song_id === songId);
      setPushingId(item?.id ?? songId);
      const name = getDeviceName() ?? fallbackDeviceName();
      // Mark it so the follow-effect applies our own push without a banner.
      selfPushedRef.current.add(songId);
      const { error } = await push(songId, name);
      if (error) selfPushedRef.current.delete(songId);
      setPushingId(null);
      if (error) {
        toast(error, 'error');
        return;
      }
      toast(`已推送《${item?.songs?.title ?? ''}》到台上`, 'success');
      setShowList(false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [push, items, status, toast],
  );

  // ---------------- follow the whiteboard ----------------
  const liveIndex = useMemo(
    () => items.findIndex((i) => i.song_id === live?.active_song_id),
    [items, live?.active_song_id],
  );
  const liveSongId = live?.active_song_id ?? null;

  /**
   * A remote push no longer yanks the receiver's screen.
   *
   * Broadcasts now arrive as an offer: the stage keeps showing what the
   * receiver is looking at and shows a banner naming the incoming song. They
   * switch when they choose — so a leader changing the set never interrupts
   * someone mid-verse on a different device.
   */
  const [pending, setPending] = useState<{ songId: string; title: string; by: string } | null>(
    null,
  );
  const selfPushedRef = useRef<Set<string>>(new Set());

  /**
   * Remembers which push this device has already declined, so dismissing is not
   * undone by a reload, a reconnect, or the browser back button. Keyed by the
   * push's server timestamp, which is unique per broadcast.
   */
  const dismissedKey = (listId?: string, at?: string | null) =>
    listId && at ? `worship_push_dismissed:${listId}` : '';

  const isDismissed = (listId?: string, at?: string | null) => {
    const k = dismissedKey(listId, at);
    if (!k || typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(k) === at;
    } catch {
      return false;
    }
  };

  const rememberDismissed = (listId?: string, at?: string | null) => {
    const k = dismissedKey(listId, at);
    if (!k) return;
    try {
      window.localStorage.setItem(k, at as string);
    } catch {
      /* storage full or blocked — the in-memory state still hides it */
    }
  };

  const current = items[index];

  useEffect(() => {
    if (!liveSongId || liveIndex < 0) return;
    // Our own push applies immediately — we already chose it.
    if (selfPushedRef.current.has(liveSongId)) {
      selfPushedRef.current.delete(liveSongId);
      setIndex(liveIndex);
      setManual(false);
      setPending(null);
      return;
    }
    // Already looking at it: nothing to offer.
    if (current?.song_id === liveSongId) {
      setPending(null);
      return;
    }
    // The receiver already said no to this exact push.
    if (isDismissed(listId, live?.updated_at)) {
      setPending(null);
      return;
    }
    setPending({
      songId: liveSongId,
      title: items[liveIndex]?.songs?.title ?? '',
      by: live?.pushed_by_name ?? '團隊成員',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveSongId, liveIndex, live?.updated_at]);

  const acceptPending = () => {
    if (!pending) return;
    const i = items.findIndex((it) => it.song_id === pending.songId);
    if (i >= 0) setIndex(i);
    setManual(false);
    setPending(null);
  };

  useEffect(() => {
    if (items.length && index > items.length - 1) setIndex(items.length - 1);
  }, [items.length, index]);

  /**
   * The key of THIS SERVICE — what the user set in the list.
   *
   * Falls back to the library's original key for songs that were never given a
   * service key. Every key label on the stage reads this, so the bar, the song
   * list and the lyrics header can never disagree.
   */
  const serviceKey = listKey(current);
  /** The key the library's chords are actually written in. */
  const originalKey = current?.songs?.original_key ?? serviceKey;
  /**
   * Semitones from the song's ORIGINAL key to the key the list asks for.
   *
   * The lyrics in the library are written in original_key; service_key is the
   * key chosen for this service. Without this, a G song played in F rendered
   * original chords (G C D Em) under an F header — the offset only ever moved
   * when the leader touched the stepper.
   */
  const serviceOffset = useMemo(() => keyDistance(originalKey, serviceKey), [originalKey, serviceKey]);
  /** Stepper value on top of the service key; 0 means "at the list key". */
  const totalOffset = serviceOffset + offset;
  const sungKey = serviceKey ? transposeKey(serviceKey, offset) : originalKey;
  const displayLyrics = useMemo(() => {
    const raw = current?.songs?.lyrics ?? '';
    if (!totalOffset) return raw;
    return transposeLyrics(raw, totalOffset, sungKey);
  }, [current?.songs?.lyrics, totalOffset, sungKey]);

  // A new song starts from its own key, not the previous song's transpose.
  //
  // The VIEW is deliberately NOT reset: if the leader has chosen lyrics, every
  // later song stays on lyrics. Resetting to the sheet on each change meant the
  // pane flipped back mid-set, which is exactly when nobody can afford to hunt
  // for the toggle. Songs with no sheet still fall back to lyrics via `plan`.
  useEffect(() => {
    setOffset(0);
  }, [current?.id]);

  const isLive = Boolean(liveSongId && current?.song_id === liveSongId);

  // ---------------- current song sheets ----------------
  const { sheets, urls, loading: sheetsLoading, fromCache } = useSongSheets(
    current?.song_id,
    status !== 'offline',
  );

  const pagePaths = useMemo(
    () => sheets.map((s) => s.file_url).filter((p) => urls.has(p)),
    [sheets, urls],
  );
  const hasSheet = pagePaths.length > 0;
  /**
   * Which pane to show.
   *
   * Two rules, in order:
   *  1. No sheet images at all -> lyrics. Forcing the sheet view left people on
   *     "此詩歌沒有樂譜影像" with no obvious way out.
   *  2. Otherwise open on the sheet image, then let the user's toggle win.
   */
  // The stage opens on the SHEET image by default: it is the authoritative
  // source (chords, layout, dynamics markings) and what players read from.
  // Lyrics remain one tap away, and songs with no sheet fall back to them.
  const preferred: View = 'sheet';
  const plan: View = sheetsLoading ? view : !hasSheet ? 'lyrics' : viewChosen ? view : preferred;

  // Preload neighbours so a push never waits on the network.
  useEffect(() => {
    const n = items[index + 1]?.song_id;
    const p = items[index - 1]?.song_id;
    if (n) void prefetchSongPages(n);
    if (p) void prefetchSongPages(p);
  }, [items, index]);

  // ---------------- controls ----------------
  const fullscreenRef = useRef<() => void>(() => {});

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      toast('此瀏覽器不支援全螢幕', 'info');
    }
  }, [toast]);
  fullscreenRef.current = () => void toggleFullscreen();

  const go = useCallback(
    (delta: number) => {
      setIndex((i) => {
        const next = Math.min(Math.max(i + delta, 0), Math.max(items.length - 1, 0));
        if (next !== i) setManual(true);
        return next;
      });
    },
    [items.length],
  );

  const chordKey = hasChords(current?.songs?.lyrics);

  const nextItem = items[index + 1];
  const nextTransition = transitionLabel(current?.transition);
  const effectiveFont = lyricFont ?? (isWide ? 19 : 17);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === 'INPUT' ||
          t.tagName === 'TEXTAREA' ||
          t.tagName === 'SELECT' ||
          t.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        go(1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        go(-1);
      } else if (e.key === ' ' && t?.tagName !== 'BUTTON' && t?.tagName !== 'A') {
        e.preventDefault();
        go(1);
      } else if (e.key === 'c' && chordKey) setShowChords((v) => !v);
      else if (e.key === 'd') toggleDark();
      else if (e.key === 'f') fullscreenRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, chordKey, toggleDark]);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const set = () => setIsWide(mq.matches);
    set();
    mq.addEventListener('change', set);
    return () => mq.removeEventListener('change', set);
  }, []);

  useEffect(() => {
    const on = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  if (missing) {
    return (
      <div className="grid min-h-dvh place-items-center bg-[var(--bg)] px-4 text-center">
        <div>
          <p className="text-sm font-medium">找不到這個清單</p>
          <p className="mt-1 text-xs text-[var(--muted-fg)]">
            可能已被刪除（超過 3 個月的清單會自動刪除）。
          </p>
          <Link href="/" className="mt-3 inline-block text-sm underline">
            回清單列表
          </Link>
        </div>
      </div>
    );
  }

  const offline = status === 'offline';

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden bg-[var(--bg)]">
      {pending ? (
        <IncomingPushBanner
          title={pending.title}
          by={pending.by}
          onAccept={acceptPending}
          onDismiss={() => {
            rememberDismissed(listId, live?.updated_at);
            setPending(null);
          }}
        />
      ) : null}

        {detailsOpen && current ? (
          <div className="absolute inset-x-0 bottom-0 z-40 sm:hidden">
            <StageMetricsPanel
              item={current}
              sungKey={sungKey}
              offset={offset}
              onClose={() => setDetailsOpen(false)}
              variant="sheet"
            />
          </div>
        ) : null}

      {/* status strip */}
      <div
        className={`flex h-8 shrink-0 items-center gap-2 px-3 text-[11px] ${
          offline ? 'bg-rose-600 text-white' : 'border-b border-[var(--border)]'
        }`}
      >
        {offline ? (
          <>
            <WifiOff size={12} />
            <span>離線中，顯示已快取內容</span>
          </>
        ) : status !== 'subscribed' ? (
          <>
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500" />
            <span>重新連線中…</span>
          </>
        ) : (
          <>
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            <span className="text-[var(--muted-fg)]">已連線</span>
          </>
        )}
        <span className={`truncate ${offline ? '' : 'text-[var(--muted-fg)]'}`}>{list?.title}</span>

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {manual ? (
            <button
              onClick={() => {
                setManual(false);
                if (liveIndex >= 0) setIndex(liveIndex);
              }}
              className="rounded-full bg-[var(--soft)] px-2 py-0.5 text-[10px] text-[var(--fg)]"
            >
              返回 Live
            </button>
          ) : null}
          {isLive ? (
            <span className="flex items-center gap-1 rounded-full bg-[var(--live)] px-2 py-0.5 text-[10px] font-medium text-white">
              <Radio size={10} className="animate-pulse" /> Live
            </span>
          ) : null}
          {fromCache ? (
            <span className="rounded bg-[var(--soft)] px-1.5 py-0.5 text-[10px] text-[var(--muted-fg)]">
              快取
            </span>
          ) : null}
          <span className={isHeld ? 'text-[var(--muted-fg)]' : 'text-amber-500'}>
            {isHeld ? '螢幕常亮' : '螢幕可能變暗'}
          </span>
        </div>
      </div>

      {/* main — the right padding reserves the metrics rail on tablet+, so the
          sheet stays centred in the space that is actually visible. */}
      <div
        className={`relative flex min-h-0 flex-1 ${
          !showList && railOpen ? 'sm:pr-64 lg:pr-72' : ''
        }`}
      >
        {plan === 'sheet' ? (
          <SheetViewer
            urls={urls}
            pageNumbers={pagePaths}
            dark={dark}
            onPageChange={(i, total) => setPageInfo({ index: i, total })}
            className="p-1 sm:p-3"
          />
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-10">
            <div className="mx-auto max-w-3xl">
              {/* Title takes the remaining width and truncates; the key group is
                  shrink-0 so a long title can never push the transpose controls
                  off screen. `min-w-0` on the h1 is what allows truncation —
                  without it a flex child refuses to shrink below content width. */}
              <div className="mb-4 flex items-center gap-2.5">
                <h1 className="min-w-0 flex-1 truncate text-2xl font-semibold tracking-tight sm:text-3xl">
                  {current?.songs?.title ?? '—'}
                </h1>

                <div className="flex shrink-0 items-center gap-1.5">
                  <div className="flex items-center rounded-lg border border-[var(--border)]">
                    <button
                      onClick={() => stepLyricFont(-2, effectiveFont)}
                      disabled={effectiveFont <= 14}
                      aria-label="縮小字體"
                      className="grid h-8 w-8 place-items-center rounded-l-lg text-xs font-medium text-[var(--muted-fg)] hover:bg-[var(--soft)] hover:text-[var(--accent)] disabled:opacity-35"
                    >
                      A−
                    </button>
                    <button
                      onClick={() => stepLyricFont(2, effectiveFont)}
                      disabled={effectiveFont >= 28}
                      aria-label="放大字體"
                      className="grid h-8 w-8 place-items-center rounded-r-lg border-l border-[var(--border)] text-xs font-semibold text-[var(--muted-fg)] hover:bg-[var(--soft)] hover:text-[var(--accent)] disabled:opacity-35"
                    >
                      A+
                    </button>
                  </div>

                {sungKey ? (
                  <div className="flex shrink-0 items-center gap-1.5">
                    {/* Sounding key. The list key is what it shows at offset 0;
                        once nudged, the key you left behind is echoed beside it
                        so the leader can see the shift without doing arithmetic. */}
                    <span className="rounded-md bg-[var(--soft)] px-2 py-0.5 font-mono text-sm font-semibold text-[var(--accent)]">
                      {sungKey}
                    </span>
                    {offset !== 0 && serviceKey ? (
                      <span className="font-mono text-[11px] text-[var(--muted-fg)]">{serviceKey}</span>
                    ) : null}

                    {/* Transpose stepper sits beside the key it changes, not in
                        the bottom bar: the result is immediately visible here. */}
                    <div className="flex items-center rounded-lg border border-[var(--border)]">
                      <button
                        onClick={() => setOffset((v) => v - 1)}
                        aria-label="降半音"
                        className="grid h-8 w-8 place-items-center rounded-l-lg text-[var(--muted-fg)] hover:bg-[var(--soft)] hover:text-[var(--accent)]"
                      >
                        −
                      </button>
                      <span className="min-w-7 text-center font-mono text-[11px] tabular-nums text-[var(--muted-fg)]">
                        {offset > 0 ? `+${offset}` : offset}
                      </span>
                      <button
                        onClick={() => setOffset((v) => v + 1)}
                        aria-label="升半音"
                        className="grid h-8 w-8 place-items-center rounded-r-lg text-[var(--muted-fg)] hover:bg-[var(--soft)] hover:text-[var(--accent)]"
                      >
                        +
                      </button>
                    </div>
                  </div>
                ) : null}
                </div>
              </div>
              <ChordLyrics
                lyrics={displayLyrics}
                showChords={showChords}
                style={{ fontSize: `${effectiveFont}px` }}
              />
            </div>
          </div>
        )}

        {/* Sits low-right, clear of the sheet's page arrows which are vertically
            centred — at top-1/2 the two were easy to hit by mistake. */}
        {/* Tablet and up: metrics live in a rail, expanded by default, because
            there is room and a leader wants them at a glance. Phones use the
            floating pill instead. */}
        {!showList && railOpen ? (
          <aside className="absolute inset-y-0 right-0 z-10 hidden w-64 flex-col border-l border-[var(--border)] bg-[var(--card)]/95 backdrop-blur sm:flex lg:w-72">
            <div className="flex items-center gap-1 border-b border-[var(--border)] py-1 pl-3 pr-1.5 text-xs font-medium">
              <span className="flex-1 truncate">{current?.songs?.title ?? '—'}</span>
              {current ? (
                <Link
                  href={`/lists/?id=${listId}`}
                  aria-label="編輯敬拜清單"
                  className="grid h-9 w-9 place-items-center rounded-lg text-[var(--muted-fg)] hover:bg-[var(--soft)]"
                >
                  <Pencil size={14} />
                </Link>
              ) : null}
              <button
                onClick={() => setRail(false)}
                aria-label="收起資料欄"
                title="收起資料欄，讓樂譜用盡寬度"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[var(--muted-fg)] hover:bg-[var(--soft)]"
              >
                <PanelRightClose size={14} />
              </button>
            </div>
            {current ? (
              <StageMetricsPanel item={current} sungKey={sungKey} offset={offset} variant="rail" />
            ) : null}
          </aside>
        ) : null}

        {/* Re-open affordance: without it, collapsing the rail would be a
            one-way door with no way back. */}
        {!showList && !railOpen ? (
          <button
            onClick={() => setRail(true)}
            aria-label="展開資料欄"
            title="展開資料欄"
            className="absolute right-0 top-1/2 z-10 hidden -translate-y-1/2 rounded-l-lg border border-r-0 border-[var(--border)] bg-[var(--card)]/95 py-3 pl-1 pr-0.5 text-[var(--muted-fg)] shadow-sm backdrop-blur hover:text-[var(--accent)] sm:block"
          >
            <PanelRightOpen size={14} />
          </button>
        ) : null}

        {/* Compact metrics float above the toggle so the sheet keeps the whole
            screen; the full panel is one tap away. */}
        {current ? (
          <StageMetricsPill
            item={current}
            songKey={listKey(current)}
            hidden={metricsHidden}
            onToggleHidden={() => setMetricsHidden((v) => !v)}
            onOpenDetails={() => setDetailsOpen(true)}
            pushedDown={Boolean(pending)}
          />
        ) : null}

        <button
          onClick={() => setShowList((v) => !v)}
          className="absolute bottom-28 right-0 z-20 grid min-h-[44px] w-9 place-items-center rounded-l-xl border border-r-0 border-[var(--border)] bg-[var(--card)]/95 text-[var(--muted-fg)] shadow-sm backdrop-blur sm:bottom-32"
          aria-label="詩歌順序"
        >
          <ListMusic size={16} />
        </button>

        {showList ? (
          <aside className="absolute inset-y-0 right-0 z-30 flex w-64 flex-col border-l border-[var(--border)] bg-[var(--card)]/97 backdrop-blur sm:w-72">
            <div className="flex items-center gap-1 border-b border-[var(--border)] py-1 pl-3 pr-1.5 text-xs font-medium">
              <span className="flex-1">詩歌順序</span>
              {/* Jump straight to editing the list instead of leaving the stage
                  and hunting for it — the reason people open this panel mid-set. */}
              <Link
                href={`/lists/?id=${listId}`}
                aria-label="編輯敬拜清單"
                title="編輯敬拜清單"
                className="grid h-9 w-9 place-items-center rounded-lg text-[var(--muted-fg)] hover:bg-[var(--soft)] hover:text-[var(--fg)]"
              >
                <Pencil size={14} />
              </Link>
              <button
                onClick={() => setShowList(false)}
                aria-label="收起"
                className="grid h-9 w-9 place-items-center rounded-lg text-[var(--muted-fg)] hover:bg-[var(--soft)]"
              >
                <ChevronRight size={15} />
              </button>
            </div>
            <ol className="min-h-0 flex-1 overflow-y-auto py-1">
              {items.map((it, i) => {
                const active = i === index;
                const onLive = it.song_id === liveSongId;
                return (
                  <li key={it.id} className="flex items-stretch">
                    <button
                      onClick={() => {
                        setIndex(i);
                        setManual(true);
                        setShowList(false);
                      }}
                      className={`flex min-w-0 flex-1 items-center gap-2 px-3 py-2.5 text-left text-sm ${
                        active ? 'bg-[var(--soft)] font-medium' : ''
                      }`}
                    >
                      <span className="w-4 shrink-0 font-mono text-[10px] text-[var(--muted-fg)]">
                        {i + 1}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{it.songs?.title}</span>
                      {listKey(it) ? (
                        <span className="shrink-0 font-mono text-[10px] text-[var(--muted-fg)]">
                          {listKey(it)}
                        </span>
                      ) : null}
                    </button>
                    {/* Push to every device from the stage — same action as the
                        list editor, so the leader never has to leave the stage. */}
                    <button
                      onClick={() => void pushSong(it.song_id)}
                      disabled={pushingId === it.id || status === 'offline'}
                      aria-label={`推送 ${it.songs?.title ?? ''} 上台`}
                      className={`my-1 mr-1.5 flex shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-medium transition-colors disabled:opacity-40 ${
                        onLive
                          ? 'bg-[var(--live-soft)] text-[var(--live)]'
                          : 'bg-[var(--accent)] text-white hover:brightness-110'
                      }`}
                    >
                      {pushingId === it.id ? (
                        <Loader2 size={11} className="animate-spin" />
                      ) : (
                        <Radio size={11} />
                      )}
                      推送
                    </button>
                  </li>
                );
              })}
            </ol>
          </aside>
        ) : null}

        {live && showPushBadge ? (
          <div className="pointer-events-none absolute bottom-[5.5rem] left-0 right-0 flex justify-center">
            <span className="rounded-full bg-black/40 px-3 py-1 text-[10px] text-white backdrop-blur">
              {live.pushed_by_name ? `由 ${live.pushed_by_name} 推送 · ` : ''}
              {relativeTime(live.updated_at)}
            </span>
          </div>
        ) : null}
      </div>

      {/* bottom bar */}
      <div className="flex shrink-0 items-center gap-0.5 border-t border-[var(--border)] px-1.5 pb-[env(safe-area-inset-bottom)] [height:calc(3.66rem+env(safe-area-inset-bottom))]">
        <button
          onClick={() => go(-1)}
          disabled={index <= 0}
          aria-label="上一首"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-[var(--border)] bg-[var(--card)] text-[var(--fg)] transition-colors hover:bg-[var(--hover)] disabled:opacity-35 disabled:hover:bg-[var(--card)]"
        >
          <ChevronLeft size={24} strokeWidth={2.25} />
        </button>

        <div className="min-w-0 flex-1 text-center leading-tight">
          {/* Title with the song's key beside it: the key is what a player checks
              most often, and hiding it in the second line made people open the
              metrics panel just to read it. */}
          <p className="flex items-center justify-center gap-1.5 truncate text-sm font-medium">
            <span className="truncate">{current?.songs?.title ?? '清單沒有詩歌'}</span>
            {serviceKey ? (
              <span className="shrink-0 rounded bg-[var(--soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--accent)]">
                {sungKey || serviceKey}
              </span>
            ) : null}
          </p>
          <p className="truncate text-[10px] text-[var(--muted-fg)]">
            {items.length ? `${index + 1} / ${items.length}` : ''}
            {plan === 'sheet' && pageInfo.total > 1
              ? ` · 第 ${pageInfo.index + 1}/${pageInfo.total} 頁`
              : ''}
            {current?.notes ? ` · ${current.notes}` : ''}
          </p>
        </div>

        <button
          onClick={() => go(1)}
          disabled={index >= items.length - 1}
          aria-label="下一首"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-[var(--border)] bg-[var(--card)] text-[var(--fg)] transition-colors hover:bg-[var(--hover)] disabled:opacity-35 disabled:hover:bg-[var(--card)]"
        >
          <ChevronRight size={24} strokeWidth={2.25} />
        </button>

        {nextItem ? (
          <button
            onClick={() => go(1)}
            title={`跳至下一首：${nextItem.songs?.title ?? ''}`}
            className="hidden max-w-[260px] shrink-0 items-center gap-1 truncate rounded-full bg-[var(--soft)] px-2.5 py-1 text-[11px] text-[var(--muted-fg)] transition-colors hover:text-[var(--fg)] md:inline-flex"
          >
            <span className="shrink-0 text-[10px] opacity-75">下一首</span>
            <span className="truncate font-medium text-[var(--fg)]">{nextItem.songs?.title}</span>
            {nextTransition ? (
              <span className="shrink-0 text-[var(--accent)]">· {nextTransition}</span>
            ) : null}
          </button>
        ) : null}

        <div className="mx-0.5 h-6 w-px bg-[var(--border)]" />

        {hasSheet ? (
          <Button
            variant="ghost"
            size="sm"
            className="!px-2"
            onClick={() => {
              // Record the choice so the per-song default stops overriding it.
              setViewChosen(true);
              setView(plan === 'sheet' ? 'lyrics' : 'sheet');
            }}
            aria-label={plan === 'sheet' ? '顯示歌詞' : '顯示樂譜'}
          >
            {plan === 'sheet' ? <FileText size={16} /> : <FileImage size={16} />}
          </Button>
        ) : null}

        {chordKey && plan === 'lyrics' ? (
          <Button
            variant="ghost"
            size="sm"
            className="!px-2"
            onClick={() => setShowChords((v) => !v)}
            aria-label="切換和弦"
          >
            {showChords ? <Eye size={16} /> : <EyeOff size={16} />}
          </Button>
        ) : null}

        <Button variant="ghost" size="sm" onClick={toggleDark} className="!px-2" aria-label="深色模式">
          {dark ? <Sun size={16} /> : <Moon size={16} />}
        </Button>

        <Button
          variant="ghost"
          size="sm"
          onClick={() => void toggleFullscreen()}
          className="!px-2"
          aria-label="全螢幕"
        >
          {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </Button>

        <Link href={`/lists/?id=${listId}`}>
          <Button variant="ghost" size="sm" className="!px-2" aria-label="關閉舞台">
            <X size={16} />
          </Button>
        </Link>
      </div>

    </div>
  );
}
