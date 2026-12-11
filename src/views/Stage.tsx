'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Loader2,
  EyeOff,
  ListMusic,
  Maximize2,
  Minimize2,
  Moon,
  Pencil,
  X,
  Radio,
  SkipBack,
  SkipForward,
  Sun,
  WifiOff,
} from 'lucide-react';
import { supabase, type ListItem, type WorshipList } from '@/lib/supabase';
import { useLiveState } from '@/hooks/useLiveState';
import { useSongSheets, prefetchSongsPages } from '@/hooks/useSongData';
import { useRealtimeChannel, type Channel, type ConnStatus } from '@/hooks/useRealtimeChannel';
import { useWakeLock } from '@/hooks/useWakeLock';
import { useDarkMode } from '@/hooks/useDarkMode';
import { useResyncToast, useToast } from '@/components/Toast';
import { SheetViewer } from '@/components/SheetViewer';
import { ChordLyrics } from '@/components/ChordLyrics';
import { readListCache, saveListCache } from '@/lib/offlineCache';
import { getDeviceName, setDeviceName, fallbackDeviceName } from '@/lib/deviceName';
import { DeviceNamePrompt } from '@/components/DeviceNamePrompt';
import { hasChords, relativeTime, sortItems } from '@/lib/chords';
import { IncomingPushBanner } from '@/components/IncomingPushBanner';
import { StageFlowPanel, StageFlowRibbon } from '@/components/StageFlowRibbon';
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
  const [showList, setShowList] = useState(false);
  const [pendingPush, setPendingPush] = useState<{ songId: string; itemId?: string } | null>(null);
  const [focusMode, setFocusMode] = useState(false);
  const [activeCueIdx, setActiveCueIdx] = useState(0);
  const [sheetPage, setSheetPage] = useState(0);

  /**
   * Desktop defaults to rail collapsed so chord sheets occupy maximum screen
   * proportion; users can open the quick-push setlist rail anytime.
   */
  const [railOpen, setRailOpen] = useState(false);
  useEffect(() => {
    try {
      const v = localStorage.getItem('worship_stage_rail_open');
      if (v !== null) setRailOpen(v === '1');
    } catch {
      /* storage blocked — keep default collapsed */
    }
  }, []);
  const setRail = (open: boolean) => {
    setRailOpen(open);
    try {
      localStorage.setItem('worship_stage_rail_open', open ? '1' : '0');
    } catch {
      /* ignore */
    }
  };

  const [showRibbon, setShowRibbon] = useState(true);
  useEffect(() => {
    try {
      const v = localStorage.getItem('worship_stage_ribbon');
      if (v !== null) setShowRibbon(v === '1');
    } catch {
      /* ignore */
    }
  }, []);
  const toggleRibbon = useCallback(() => {
    setShowRibbon((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('worship_stage_ribbon', next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);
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
  const [isLandscapeWide, setIsLandscapeWide] = useState(false);
  const [flowExpanded, setFlowExpanded] = useState(false);
  const [flowPinned, setFlowPinned] = useState(false);
  const [pageInfo, setPageInfo] = useState({ index: 0, total: 0 });
  const [missing, setMissing] = useState(false);
  const [pushingId, setPushingId] = useState<string | null>(null);

  useEffect(() => {
    try {
      const landscape = window.matchMedia('(min-width: 900px) and (min-aspect-ratio: 1/1)').matches;
      if (landscape && localStorage.getItem('worship_stage_flow_expanded') === '1') {
        setFlowExpanded(true);
      }
    } catch {
      /* ignore blocked storage */
    }
  }, []);

  const setFlowMode = useCallback(
    (expanded: boolean) => {
      setFlowExpanded(expanded);
      if (!isLandscapeWide) return;
      try {
        localStorage.setItem('worship_stage_flow_expanded', expanded ? '1' : '0');
      } catch {
        /* ignore blocked storage */
      }
    },
    [isLandscapeWide],
  );

  /** First-visit coachmark for stage mode — auto-dismissed or manually closed. */
  const [showCoachmark, setShowCoachmark] = useState(false);
  const dismissCoachmark = useCallback(() => {
    setShowCoachmark(false);
    try {
      localStorage.setItem('worship_stage_coachmark_done', '1');
    } catch {
      /* storage blocked */
    }
  }, []);
  useEffect(() => {
    try {
      if (!localStorage.getItem('worship_stage_coachmark_done')) {
        setShowCoachmark(true);
        const t = window.setTimeout(dismissCoachmark, 7000);
        return () => window.clearTimeout(t);
      }
    } catch {
      /* storage blocked — skip */
    }
  }, [dismissCoachmark]);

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
  const removeSelfPushed = (songId: string, itemId: string | undefined) => {
    const queue = selfPushedRef.current.get(songId);
    if (!queue?.length) return;
    const idx = queue.indexOf(itemId);
    if (idx >= 0) queue.splice(idx, 1);
    else queue.pop();
    if (queue.length === 0) selfPushedRef.current.delete(songId);
  };

  /** Push a song to every device from the stage sidebar. */
  const executePush = useCallback(
    async (songId: string, deviceName: string, itemId?: string) => {
      const item =
        (itemId ? items.find((i) => i.id === itemId) : undefined) ??
        items.find((i) => i.song_id === songId);
      const targetItemId = item?.id ?? itemId;
      setPushingId(targetItemId ?? songId);
      // Queue per songId so rapid pushes of the same song never overwrite each other.
      const queue = selfPushedRef.current.get(songId) ?? [];
      queue.push(targetItemId);
      selfPushedRef.current.set(songId, queue);
      try {
        const { error } = await push(songId, deviceName, targetItemId ?? null);
        if (error) {
          removeSelfPushed(songId, targetItemId);
          toast(error, 'error');
          return;
        }
        toast(`已推送《${item?.songs?.title ?? ''}》到台上`, 'success');
        setShowList(false);
      } catch {
        removeSelfPushed(songId, targetItemId);
        toast('推送失敗，請重試', 'error');
      } finally {
        setPushingId(null);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [push, items, toast],
  );

  const pushSong = useCallback(
    async (songId: string, itemId?: string) => {
      if (!songId || status === 'offline') return;
      const existing = getDeviceName();
      if (!existing) {
        let skipped = false;
        try {
          skipped = sessionStorage.getItem('worship_name_skipped') === '1';
        } catch {
          skipped = false;
        }
        if (!skipped) {
          setPendingPush({ songId, itemId });
          return;
        }
      }
      await executePush(songId, existing ?? fallbackDeviceName(), itemId);
    },
    [executePush, status],
  );

  // ---------------- follow the whiteboard ----------------
  const liveSongId = live?.active_song_id ?? null;
  const liveItemId = live?.active_item_id ?? null;
  const liveIndex = useMemo(() => {
    if (liveItemId) {
      const byItem = items.findIndex((i) => i.id === liveItemId);
      if (byItem >= 0) return byItem;
    }
    return items.findIndex((i) => i.song_id === liveSongId);
  }, [items, liveItemId, liveSongId]);

  /**
   * A remote push no longer yanks the receiver's screen.
   *
   * Broadcasts now arrive as an offer: the stage keeps showing what the
   * receiver is looking at and shows a banner naming the incoming song. They
   * switch when they choose — so a leader changing the set never interrupts
   * someone mid-verse on a different device.
   */
  const [pending, setPending] = useState<{
    songId: string;
    itemId?: string | null;
    title: string;
    by: string;
  } | null>(null);
  const selfPushedRef = useRef<Map<string, Array<string | undefined>>>(new Map());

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
    // Our own push applies immediately — land on the exact pushed occurrence (even for repeats).
    const selfQueue = selfPushedRef.current.get(liveSongId);
    if (selfQueue?.length) {
      const matchIdx = liveItemId ? selfQueue.indexOf(liveItemId) : 0;
      const targetItemId =
        matchIdx >= 0 ? selfQueue.splice(matchIdx, 1)[0] : selfQueue.shift();
      if (selfQueue.length === 0) selfPushedRef.current.delete(liveSongId);
      const targetIdx = targetItemId ? items.findIndex((i) => i.id === targetItemId) : -1;
      setIndex(targetIdx >= 0 ? targetIdx : liveIndex);
      setManual(false);
      setPending(null);
      return;
    }
    // Already looking at it: nothing to offer.
    if (liveItemId ? current?.id === liveItemId : current?.song_id === liveSongId) {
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
      itemId: liveItemId,
      title: items[liveIndex]?.songs?.title ?? '',
      by: live?.pushed_by_name ?? '團隊成員',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveSongId, liveItemId, liveIndex, live?.updated_at]);

  const acceptPending = () => {
    if (!pending) return;
    const byItem = pending.itemId ? items.findIndex((it) => it.id === pending.itemId) : -1;
    const i = byItem >= 0 ? byItem : items.findIndex((it) => it.song_id === pending.songId);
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
    setActiveCueIdx(0);
    setSheetPage(0);
  }, [current?.id]);

  const isLive = Boolean(
    liveItemId ? current?.id === liveItemId : liveSongId && current?.song_id === liveSongId,
  );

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
  const plan: View = sheetsLoading ? view : !hasSheet ? 'lyrics' : viewChosen ? view : 'sheet';

  // Current-first prefetch: wait until the active song's sheet finishes loading,
  // warm the next song immediately, then warm the rest of the setlist when idle.
  const nextSongId = items[index + 1]?.song_id;
  const setlistSongKey = useMemo(() => items.map((i) => i.song_id).join(','), [items]);
  useEffect(() => {
    if (sheetsLoading || !setlistSongKey) return;
    if (nextSongId) {
      void prefetchSongsPages([nextSongId]);
    }
    const rest = setlistSongKey
      .split(',')
      .filter((id) => id && id !== current?.song_id && id !== nextSongId);
    if (!rest.length) return;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const handle = win.requestIdleCallback(() => void prefetchSongsPages(rest), { timeout: 2500 });
      return () => win.cancelIdleCallback?.(handle);
    }
    const timer = window.setTimeout(() => void prefetchSongsPages(rest), 1500);
    return () => window.clearTimeout(timer);
  }, [sheetsLoading, setlistSongKey, current?.song_id, nextSongId]);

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
  const fontStyle = useMemo(() => ({ fontSize: `${effectiveFont}px` }), [effectiveFont]);
  const handlePageChange = useCallback((i: number, total: number) => {
    setSheetPage(i);
    setPageInfo((prev) => (prev.index === i && prev.total === total ? prev : { index: i, total }));
  }, []);
  const handleToggleFlowExpand = useCallback(() => {
    setFlowMode(!flowExpanded);
  }, [flowExpanded, setFlowMode]);
  const handleCollapseFlow = useCallback(() => {
    setFlowMode(false);
  }, [setFlowMode]);
  const handleToggleFlowPin = useCallback(() => {
    setFlowPinned((v) => !v);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (pendingPush) {
        if (e.key === 'Escape') setPendingPush(null);
        return;
      }
      if (flowExpanded && !isLandscapeWide && e.key === 'Escape') {
        setFlowMode(false);
        return;
      }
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
  }, [go, chordKey, toggleDark, pendingPush, flowExpanded, isLandscapeWide, setFlowMode]);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const set = () => setIsWide(mq.matches);
    set();
    mq.addEventListener('change', set);
    return () => mq.removeEventListener('change', set);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 900px) and (min-aspect-ratio: 1/1)');
    const set = () => setIsLandscapeWide(mq.matches);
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
  const tempo = current?.tempo ?? current?.songs?.tempo ?? null;
  const currentTransition = transitionLabel(current?.transition);
  const hasFlow = Boolean(current?.flow?.length);
  const showFlowDock = !focusMode && showRibbon && hasFlow && flowExpanded && isLandscapeWide;
  const showFlowPopover =
    !focusMode && showRibbon && hasFlow && flowExpanded && isWide && !isLandscapeWide;
  const showTopRibbon = !focusMode && showRibbon && hasFlow && !showFlowDock;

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

      {/* first-visit coachmark */}
      {showCoachmark && !focusMode ? (
        <div
          role="status"
          onClick={dismissCoachmark}
          className="pointer-events-auto absolute bottom-[calc(4rem+env(safe-area-inset-bottom))] right-2.5 z-30 max-w-[min(calc(100vw-1.25rem),280px)] cursor-pointer animate-fade-out rounded-2xl bg-black/85 px-3.5 py-2.5 pr-8 text-xs text-white shadow-lg backdrop-blur after:absolute after:right-14 after:top-full after:-mt-0.5 after:border-[6px] after:border-transparent after:border-t-black/85"
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              dismissCoachmark();
            }}
            aria-label="關閉提示"
            className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full text-white/70 hover:bg-white/15 hover:text-white"
          >
            <X size={13} />
          </button>
          <p className="font-semibold">本地翻歌 vs 全團推送</p>
          <p className="mt-0.5 leading-relaxed text-white/85">
            翻歌只改你螢幕；按<strong>「推送」</strong>才通知全團
          </p>
          <span className="mt-1 block text-xs text-white/65">
            左右滑翻頁 · 雙指／雙擊縮放，放大後可拖移
          </span>
        </div>
      ) : null}

      {/* compact readable upper bar */}
      {!focusMode ? (
        <header
          className={`flex h-11 shrink-0 items-center justify-between gap-1.5 border-b px-2 sm:px-3 ${
            offline
              ? 'border-rose-700 bg-rose-600 text-white'
              : 'border-[var(--border)] bg-[var(--card)]'
          }`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <Link
              href={`/lists/?id=${listId}`}
              aria-label="返回清單"
              className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg transition-colors ${
                offline ? 'hover:bg-white/15' : 'text-[var(--fg)] hover:bg-[var(--soft)]'
              }`}
            >
              <ChevronLeft size={20} />
            </Link>

            {offline ? (
              <WifiOff size={15} className="shrink-0" aria-label="離線中" />
            ) : status !== 'subscribed' ? (
              <span
                className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-amber-500"
                title="重新連線中"
              />
            ) : (
              <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" title="已連線" />
            )}

            <span className="min-w-0 truncate text-[15px] font-semibold tracking-tight sm:text-base">
              {current?.songs?.title ?? list?.title ?? '清單沒有詩歌'}
            </span>

            {sungKey || serviceKey || tempo ? (
              <span
                className={`shrink-0 font-mono text-[13px] font-semibold tabular-nums ${
                  offline ? 'text-white/90' : 'text-[var(--accent)]'
                }`}
              >
                {sungKey || serviceKey}
                {offset !== 0 ? (offset > 0 ? `+${offset}` : offset) : ''}
                {tempo ? ` · ${tempo}` : ''}
                {tempo ? <span className="hidden sm:inline"> BPM</span> : null}
              </span>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {manual ? (
              <button
                type="button"
                onClick={() => {
                  setManual(false);
                  if (liveIndex >= 0) setIndex(liveIndex);
                }}
                className="min-h-[34px] rounded-lg bg-[var(--live-soft)] px-2 text-[13px] font-semibold text-[var(--live)]"
              >
                <span className="sm:hidden">回 Live</span>
                <span className="hidden sm:inline">返回 Live</span>
              </button>
            ) : isLive ? (
              <span
                className={`hidden items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold sm:inline-flex ${
                  offline ? 'bg-white/20 text-white' : 'bg-[var(--live-soft)] text-[var(--live)]'
                }`}
              >
                <Radio size={11} /> Live
              </span>
            ) : null}

            {!isHeld ? (
              <span className="hidden text-xs font-medium text-amber-500 md:inline">
                螢幕可能變暗
              </span>
            ) : null}

            {current?.flow?.length ? (
              <button
                type="button"
                onClick={toggleRibbon}
                className={`hidden min-h-[34px] items-center rounded-lg px-2 text-[13px] font-medium transition-colors sm:inline-flex ${
                  offline
                    ? 'hover:bg-white/15'
                    : 'text-[var(--muted-fg)] hover:bg-[var(--soft)] hover:text-[var(--fg)]'
                }`}
              >
                {showRibbon ? '藏流程' : '顯流程'}
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => setFocusMode(true)}
              className={`hidden min-h-[34px] items-center rounded-lg px-2 text-[13px] font-medium transition-colors sm:inline-flex ${
                offline
                  ? 'hover:bg-white/15'
                  : 'text-[var(--muted-fg)] hover:bg-[var(--soft)] hover:text-[var(--fg)]'
              }`}
            >
              專注
            </button>

            <button
              type="button"
              onClick={toggleDark}
              aria-label="深色模式"
              className={`hidden h-9 w-9 place-items-center rounded-lg transition-colors sm:grid ${
                offline ? 'hover:bg-white/15' : 'text-[var(--muted-fg)] hover:bg-[var(--soft)]'
              }`}
            >
              {dark ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              aria-label="全螢幕"
              className={`hidden h-9 w-9 place-items-center rounded-lg transition-colors sm:grid ${
                offline ? 'hover:bg-white/15' : 'text-[var(--muted-fg)] hover:bg-[var(--soft)]'
              }`}
            >
              {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>

            <button
              type="button"
              onClick={() => setRail(!railOpen)}
              className={`hidden min-h-[36px] items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-semibold transition-colors sm:inline-flex ${
                railOpen
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : offline
                    ? 'border-white/35 bg-white/10 text-white'
                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] hover:bg-[var(--soft)]'
              }`}
            >
              <ListMusic size={15} />
              <span>歌單 ({items.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setShowList((v) => !v)}
              aria-label="開啟歌單與舞台工具"
              className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 text-[13px] font-semibold sm:hidden ${
                showList
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : offline
                    ? 'border-white/35 bg-white/10 text-white'
                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg)]'
              }`}
            >
              <ListMusic size={15} />
              <span>歌單</span>
            </button>
          </div>
        </header>
      ) : null}

      {/* horizontal long-flow cue ribbon */}
      {showTopRibbon && current ? (
        <StageFlowRibbon
          item={current}
          activeIdx={activeCueIdx}
          onSelectIdx={setActiveCueIdx}
          onHide={toggleRibbon}
          expanded={showFlowPopover}
          onToggleExpand={handleToggleFlowExpand}
        />
      ) : null}

      {/* main workspace */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Desktop collapsible left setlist rail */}
        {!focusMode && railOpen ? (
          <aside className="hidden w-56 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--card)] sm:flex lg:w-64">
            <div className="flex items-center gap-1 border-b border-[var(--border)] py-1.5 pl-3 pr-1.5 text-[13px] font-semibold">
              <span className="min-w-0 flex-1 truncate">本場歌單 ({items.length})</span>
              <Link
                href={`/lists/?id=${listId}`}
                aria-label="編輯敬拜清單"
                title="編輯敬拜清單"
                className="grid h-8 w-8 place-items-center rounded-lg text-[var(--muted-fg)] hover:bg-[var(--soft)] hover:text-[var(--fg)]"
              >
                <Pencil size={14} />
              </Link>
              <button
                type="button"
                onClick={() => setRail(false)}
                aria-label="收合歌單"
                className="grid h-8 w-8 place-items-center rounded-lg text-[var(--muted-fg)] hover:bg-[var(--soft)]"
              >
                <X size={15} />
              </button>
            </div>

            <ol className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
              {items.map((it, i) => {
                const active = i === index;
                const onLive = liveItemId ? it.id === liveItemId : it.song_id === liveSongId;
                const k = listKey(it);
                const t = it.tempo ?? it.songs?.tempo;
                return (
                  <li
                    key={it.id}
                    className={`flex items-center gap-1.5 rounded-xl border p-1.5 ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-transparent hover:bg-[var(--soft)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setIndex(i);
                        setManual(true);
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate text-[14px] font-semibold text-[var(--fg)]">
                        {i + 1}. {it.songs?.title}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-xs text-[var(--muted-fg)]">
                        {[k, t ? `${t} BPM` : ''].filter(Boolean).join(' · ') || '—'}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void pushSong(it.song_id, it.id)}
                      disabled={pushingId === it.id || offline}
                      aria-label={`推送 ${it.songs?.title ?? ''} 上台`}
                      className={`flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-semibold transition-colors disabled:opacity-40 ${
                        onLive
                          ? 'bg-[var(--live-soft)] text-[var(--live)]'
                          : 'bg-[var(--accent)] text-white hover:brightness-110'
                      }`}
                    >
                      {pushingId === it.id ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        <Radio size={12} />
                      )}
                      推送
                    </button>
                  </li>
                );
              })}
            </ol>

            {currentTransition || current?.notes ? (
              <div className="space-y-1 border-t border-[var(--border)] bg-[var(--bg)]/60 p-3 text-xs text-[var(--muted-fg)]">
                {currentTransition ? (
                  <p>
                    <span className="font-semibold text-[var(--fg)]">接下一首：</span>
                    {currentTransition}
                    {current?.transition_note ? ` · ${current.transition_note}` : ''}
                  </p>
                ) : null}
                {current?.notes ? (
                  <p>
                    <span className="font-semibold text-[var(--fg)]">備註：</span>
                    {current.notes}
                  </p>
                ) : null}
              </div>
            ) : null}
          </aside>
        ) : null}

        {/* Dominant Chord Sheet / Lyrics Canvas */}
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {plan === 'sheet' ? (
            <SheetViewer
              urls={urls}
              pageNumbers={pagePaths}
              dark={dark}
              pageIndex={sheetPage}
              hideFooter
              loading={sheetsLoading}
              onPageChange={handlePageChange}
              className="p-0.5 sm:p-2"
            />
          ) : (
            <>
              {/* Sticky slim transpose & lyric font bar */}
              {!focusMode ? (
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--card)] px-3 py-1.5">
                  {sungKey ? (
                    <div className="flex items-center gap-1.5">
                      <div className="flex items-center rounded-lg border border-[var(--border)] bg-[var(--bg)]">
                        <button
                          type="button"
                          onClick={() => setOffset((v) => v - 1)}
                          aria-label="降半音"
                          className="grid h-9 w-9 place-items-center rounded-l-lg text-[15px] font-semibold text-[var(--fg)] hover:bg-[var(--soft)]"
                        >
                          −
                        </button>
                        <span className="min-w-14 px-2 text-center font-mono text-sm font-semibold text-[var(--accent)]">
                          {sungKey}
                          {offset !== 0 ? (
                            <span className="ml-1 text-xs text-[var(--muted-fg)]">
                              ({offset > 0 ? `+${offset}` : offset})
                            </span>
                          ) : null}
                        </span>
                        <button
                          type="button"
                          onClick={() => setOffset((v) => v + 1)}
                          aria-label="升半音"
                          className="grid h-9 w-9 place-items-center rounded-r-lg text-[15px] font-semibold text-[var(--fg)] hover:bg-[var(--soft)]"
                        >
                          +
                        </button>
                      </div>
                      {offset !== 0 && serviceKey ? (
                        <span className="hidden font-mono text-xs text-[var(--muted-fg)] sm:inline">
                          原調 {serviceKey}
                        </span>
                      ) : null}
                    </div>
                  ) : (
                    <span className="text-[13px] font-medium text-[var(--muted-fg)]">純歌詞模式</span>
                  )}

                  <div className="flex items-center gap-1.5">
                    {chordKey ? (
                      <button
                        type="button"
                        onClick={() => setShowChords((v) => !v)}
                        aria-label="切換和弦"
                        className="inline-flex h-9 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[13px] font-medium text-[var(--fg)] hover:bg-[var(--soft)]"
                      >
                        {showChords ? <Eye size={14} /> : <EyeOff size={14} />}
                        <span>{showChords ? '藏和弦' : '顯和弦'}</span>
                      </button>
                    ) : null}
                    <div className="flex items-center rounded-lg border border-[var(--border)] bg-[var(--bg)]">
                      <button
                        type="button"
                        onClick={() => stepLyricFont(-2, effectiveFont)}
                        disabled={effectiveFont <= 14}
                        aria-label="縮小字體"
                        className="grid h-9 w-9 place-items-center rounded-l-lg text-[13px] font-semibold text-[var(--fg)] hover:bg-[var(--soft)] disabled:opacity-35"
                      >
                        A−
                      </button>
                      <button
                        type="button"
                        onClick={() => stepLyricFont(2, effectiveFont)}
                        disabled={effectiveFont >= 28}
                        aria-label="放大字體"
                        className="grid h-9 w-9 place-items-center rounded-r-lg border-l border-[var(--border)] text-[13px] font-semibold text-[var(--fg)] hover:bg-[var(--soft)] disabled:opacity-35"
                      >
                        A+
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}

              <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-10">
                <div className="mx-auto max-w-3xl">
                  <ChordLyrics
                    lyrics={displayLyrics}
                    showChords={showChords}
                    style={fontStyle}
                  />
                </div>
              </div>
            </>
          )}
        </div>

        {/* Landscape/Desktop right flow dock & Portrait 2A vertical popover */}
        {showFlowDock && current ? (
          <StageFlowPanel
            variant="dock"
            item={current}
            activeIdx={activeCueIdx}
            onSelectIdx={setActiveCueIdx}
            onCollapse={handleCollapseFlow}
            onHide={toggleRibbon}
          />
        ) : null}
        {showFlowPopover && current ? (
          <StageFlowPanel
            variant="popover"
            item={current}
            activeIdx={activeCueIdx}
            onSelectIdx={setActiveCueIdx}
            pinned={flowPinned}
            onTogglePin={handleToggleFlowPin}
            onCollapse={handleCollapseFlow}
          />
        ) : null}

        {/* Mobile bottom drawer: Setlist + stage utilities + notes */}
        {showList ? (
          <div
            onClick={() => setShowList(false)}
            className="absolute inset-0 z-30 flex flex-col justify-end bg-black/45 sm:hidden"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[75dvh] flex-col overflow-hidden rounded-t-2xl border-t border-[var(--border)] bg-[var(--card)] pb-[env(safe-area-inset-bottom)] shadow-xl"
            >
              <div className="flex items-center gap-1 border-b border-[var(--border)] py-2 pl-4 pr-2">
                <span className="flex-1 text-[15px] font-semibold">
                  歌單與舞台工具 ({items.length})
                </span>
                <Link
                  href={`/lists/?id=${listId}`}
                  aria-label="編輯敬拜清單"
                  className="grid h-10 w-10 place-items-center rounded-lg text-[var(--muted-fg)] hover:bg-[var(--soft)]"
                >
                  <Pencil size={16} />
                </Link>
                <button
                  type="button"
                  onClick={() => setShowList(false)}
                  aria-label="關閉面板"
                  className="grid h-10 w-10 place-items-center rounded-lg text-[var(--muted-fg)] hover:bg-[var(--soft)]"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5 border-b border-[var(--border)] px-3 py-2">
                <button
                  type="button"
                  onClick={() => {
                    setFocusMode(true);
                    setShowList(false);
                  }}
                  className="min-h-[38px] rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 text-[13px] font-medium"
                >
                  專注模式
                </button>
                {current?.flow?.length ? (
                  <button
                    type="button"
                    onClick={toggleRibbon}
                    className="min-h-[38px] rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 text-[13px] font-medium"
                  >
                    {showRibbon ? '隱藏段落流程' : '顯示段落流程'}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={toggleDark}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 text-[13px] font-medium"
                >
                  {dark ? <Sun size={14} /> : <Moon size={14} />}
                  <span>{dark ? '淺色' : '深色'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 text-[13px] font-medium"
                >
                  {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                  <span>{isFullscreen ? '退出全螢幕' : '全螢幕'}</span>
                </button>
              </div>

              <ol className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2.5">
                {items.map((it, i) => {
                  const active = i === index;
                  const onLive = liveItemId ? it.id === liveItemId : it.song_id === liveSongId;
                  const k = listKey(it);
                  const t = it.tempo ?? it.songs?.tempo;
                  const tr = transitionLabel(it.transition);
                  return (
                    <li
                      key={it.id}
                      className={`flex items-center gap-2 rounded-xl border p-1.5 ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                          : 'border-transparent bg-[var(--bg)]/40'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setIndex(i);
                          setManual(true);
                          setShowList(false);
                        }}
                        className="min-h-[44px] min-w-0 flex-1 px-1.5 text-left"
                      >
                        <div className="truncate text-[15px] font-semibold">
                          {i + 1}. {it.songs?.title}
                        </div>
                        <div className="truncate font-mono text-xs text-[var(--muted-fg)]">
                          {[k, t ? `${t} BPM` : '', tr ? `→ ${tr}` : ''].filter(Boolean).join(' · ')}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void pushSong(it.song_id, it.id)}
                        disabled={pushingId === it.id || offline}
                        aria-label={`推送 ${it.songs?.title ?? ''} 上台`}
                        className={`flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg px-3 text-[13px] font-semibold disabled:opacity-40 ${
                          onLive
                            ? 'bg-[var(--live-soft)] text-[var(--live)]'
                            : 'bg-[var(--accent)] text-white'
                        }`}
                      >
                        {pushingId === it.id ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Radio size={13} />
                        )}
                        推送
                      </button>
                    </li>
                  );
                })}
              </ol>

              {currentTransition || current?.notes ? (
                <div className="space-y-1 border-t border-[var(--border)] bg-[var(--bg)]/60 px-3.5 py-2.5 text-[13px] text-[var(--muted-fg)]">
                  {currentTransition ? (
                    <p>
                      <span className="font-semibold text-[var(--fg)]">接下一首：</span>
                      {currentTransition}
                      {current?.transition_note ? ` · ${current.transition_note}` : ''}
                    </p>
                  ) : null}
                  {current?.notes ? (
                    <p>
                      <span className="font-semibold text-[var(--fg)]">備註：</span>
                      {current.notes}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {live && showPushBadge && !pending ? (
          <div className="pointer-events-none absolute bottom-3 left-0 right-0 z-20 flex justify-center">
            <span className="rounded-full bg-black/55 px-3 py-1 text-xs text-white backdrop-blur">
              {live.pushed_by_name ? `由 ${live.pushed_by_name} 推送 · ` : ''}
              {relativeTime(live.updated_at)}
            </span>
          </div>
        ) : null}
      </div>

      {/* compact readable lower dock */}
      {!focusMode ? (
        <div className="shrink-0 border-t border-[var(--border)] bg-[var(--card)] px-1.5 pb-[env(safe-area-inset-bottom)] sm:px-3">
          <div className="flex h-[50px] items-center justify-between gap-1 sm:gap-2">
            {/* Left: Prev Song + Page Controls (or song counter) */}
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => go(-1)}
                disabled={index <= 0}
                aria-label="上一首"
                className="flex h-10 min-w-10 items-center justify-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-[13px] font-semibold text-[var(--fg)] transition-colors hover:bg-[var(--soft)] disabled:opacity-35"
              >
                <SkipBack size={18} strokeWidth={2.25} />
                <span className="hidden sm:inline">上一首</span>
              </button>

              {plan === 'sheet' && pageInfo.total > 1 ? (
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => setSheetPage((p) => Math.max(0, p - 1))}
                    disabled={pageInfo.index <= 0}
                    aria-label="上一頁"
                    className="grid h-9 w-8 place-items-center rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] hover:bg-[var(--soft)] disabled:opacity-35"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <span className="min-w-[34px] text-center font-mono text-[13px] font-semibold tabular-nums">
                    {pageInfo.index + 1}/{pageInfo.total}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSheetPage((p) => Math.min(pageInfo.total - 1, p + 1))}
                    disabled={pageInfo.index >= pageInfo.total - 1}
                    aria-label="下一頁"
                    className="grid h-9 w-8 place-items-center rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] hover:bg-[var(--soft)] disabled:opacity-35"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              ) : items.length ? (
                <span className="px-1 font-mono text-[13px] tabular-nums text-[var(--muted-fg)]">
                  {index + 1}/{items.length}
                </span>
              ) : null}
            </div>

            {/* Center: Desktop / iPad Landscape ONLY Next-Song + Transition Cue */}
            {nextItem ? (
              <button
                type="button"
                onClick={() => go(1)}
                title={`跳至下一首：${nextItem.songs?.title ?? ''}`}
                className="hidden max-w-[280px] min-w-0 items-center gap-1.5 truncate rounded-full bg-[var(--soft)] px-3 py-1.5 text-[13px] text-[var(--muted-fg)] transition-colors hover:text-[var(--fg)] md:inline-flex"
              >
                <span className="shrink-0">下一首</span>
                <span className="truncate font-semibold text-[var(--fg)]">
                  {nextItem.songs?.title}
                </span>
                {nextTransition ? (
                  <span className="shrink-0 text-[var(--accent)]">· {nextTransition}</span>
                ) : null}
              </button>
            ) : null}

            {/* Right: Sheet|Lyrics + Direct Push + Next Song */}
            <div className="flex shrink-0 items-center gap-1">
              {hasSheet ? (
                <div
                  role="group"
                  aria-label="切換樂譜或歌詞"
                  className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setViewChosen(true);
                      setView('sheet');
                    }}
                    className={`h-9 rounded-md px-2 text-[13px] font-semibold whitespace-nowrap transition-colors ${
                      plan === 'sheet'
                        ? 'bg-[var(--card)] text-[var(--fg)] shadow-sm'
                        : 'text-[var(--muted-fg)] hover:text-[var(--fg)]'
                    }`}
                  >
                    樂譜
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setViewChosen(true);
                      setView('lyrics');
                    }}
                    className={`h-9 rounded-md px-2 text-[13px] font-semibold whitespace-nowrap transition-colors ${
                      plan === 'lyrics'
                        ? 'bg-[var(--card)] text-[var(--fg)] shadow-sm'
                        : 'text-[var(--muted-fg)] hover:text-[var(--fg)]'
                    }`}
                  >
                    歌詞
                  </button>
                </div>
              ) : null}

              <button
                type="button"
                onClick={() => current && void pushSong(current.song_id, current.id)}
                disabled={offline || !current || pushingId === current?.id}
                aria-label="推送目前詩歌到台上"
                className={`flex h-10 shrink-0 items-center gap-1 rounded-lg px-2.5 text-[13px] font-semibold whitespace-nowrap transition-colors disabled:opacity-40 sm:px-3 ${
                  isLive
                    ? 'bg-[var(--live-soft)] text-[var(--live)]'
                    : 'bg-[var(--accent)] text-white hover:brightness-110'
                }`}
              >
                {pushingId === current?.id ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Radio size={14} className="hidden sm:inline" />
                )}
                <span>推送</span>
              </button>

              <button
                type="button"
                onClick={() => go(1)}
                disabled={index >= items.length - 1}
                aria-label="下一首"
                className="flex h-10 min-w-10 items-center justify-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-[13px] font-semibold text-[var(--fg)] transition-colors hover:bg-[var(--soft)] disabled:opacity-35"
              >
                <span className="hidden sm:inline">下一首</span>
                <SkipForward size={18} strokeWidth={2.25} />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <button
            type="button"
            onClick={() => setFocusMode(false)}
            className="absolute right-3 top-3 z-30 min-h-[40px] rounded-full bg-black/75 px-3.5 text-[13px] font-semibold text-white shadow-md backdrop-blur hover:bg-black/85"
          >
            退出專注
          </button>
          {items.length ? (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[3px] bg-[var(--border)]"
            >
              <div
                className="h-full bg-[var(--accent)] transition-all"
                style={{ width: `${Math.round(((index + 1) / items.length) * 100)}%` }}
              />
            </div>
          ) : null}
        </>
      )}

      <DeviceNamePrompt
        open={Boolean(pendingPush)}
        initialName={fallbackDeviceName()}
        title="首次推送：為這部裝置命名"
        showWelcome={false}
        onSave={(name) => {
          setDeviceName(name);
          const target = pendingPush;
          setPendingPush(null);
          if (target) void executePush(target.songId, name, target.itemId);
        }}
        onSkip={() => {
          try {
            sessionStorage.setItem('worship_name_skipped', '1');
          } catch {
            /* ignore blocked storage */
          }
          const target = pendingPush;
          setPendingPush(null);
          if (target) void executePush(target.songId, fallbackDeviceName(), target.itemId);
        }}
      />
    </div>
  );
}
