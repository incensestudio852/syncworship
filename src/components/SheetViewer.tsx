'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, FileWarning, Loader2, Maximize2, Minus, Plus } from 'lucide-react';
import { Button } from './ui';

type ViewState = {
  scale: number;
  tx: number;
  ty: number;
};

const ZOOM_MIN = 1;
const ZOOM_MAX = 3;
const ZOOM_STEP = 0.25;
const DOUBLE_TAP_ZOOM = 1.75;
const DEFAULT_VIEW: ViewState = { scale: 1, tx: 0, ty: 0 };

/**
 * Page-image viewer with GPU-composited pinch-zoom, focal double-tap,
 * edge-clamped single-finger pan, and swipe page turns (tuned for iPad Safari/PWA).
 */
export function SheetViewer({
  urls,
  pageNumbers,
  dark,
  pageIndex,
  hideFooter = false,
  loading = false,
  onPageChange,
  className = '',
}: {
  urls: Map<string, string>;
  pageNumbers: string[]; // ordered storage paths
  dark?: boolean;
  pageIndex?: number;
  hideFooter?: boolean;
  loading?: boolean;
  onPageChange?: (index: number, total: number) => void;
  className?: string;
}) {
  const [index, setIndex] = useState(pageIndex ?? 0);
  const total = pageNumbers.length;

  useEffect(() => {
    if (typeof pageIndex === 'number' && pageIndex !== index) {
      setIndex(Math.min(Math.max(pageIndex, 0), Math.max(total - 1, 0)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageIndex, total]);

  const [view, setView] = useState<ViewState>(DEFAULT_VIEW);
  const [interacting, setInteracting] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const viewRef = useRef<ViewState>(DEFAULT_VIEW);
  viewRef.current = view;

  // Active pointer tracking for unified touch / pen / mouse gestures.
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{
    dist: number;
    midX: number; // relative to stage center
    midY: number;
    view: ViewState;
  } | null>(null);
  const panRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    view: ViewState;
    moved: boolean;
  } | null>(null);
  const swipeRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const wasPinchingRef = useRef(false);
  const lastTapRef = useRef<{ t: number; x: number; y: number } | null>(null);

  const clampScale = (s: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(s * 100) / 100));

  /**
   * Clamp pan offsets against the LIVE fitted image box (`offsetWidth`/`offsetHeight`,
   * which CSS `transform: scale()` never mutates) and the live stage box.
   * This prevents top/left clipping and stays accurate after iPad rotation or rail toggles.
   */
  const clampView = useCallback((scale: number, tx: number, ty: number): ViewState => {
    const s = clampScale(scale);
    if (s <= 1.001) return DEFAULT_VIEW;
    const stage = stageRef.current;
    const img = imgRef.current;
    if (!stage || !img) return { scale: s, tx: 0, ty: 0 };
    const vw = stage.clientWidth;
    const vh = stage.clientHeight;
    const bw = img.offsetWidth;
    const bh = img.offsetHeight;
    if (!vw || !vh || !bw || !bh) return { scale: s, tx: 0, ty: 0 };
    const maxX = Math.max(0, (bw * s - vw) / 2);
    const maxY = Math.max(0, (bh * s - vh) / 2);
    return {
      scale: s,
      tx: Math.max(-maxX, Math.min(maxX, tx)),
      ty: Math.max(-maxY, Math.min(maxY, ty)),
    };
  }, []);

  /** Scale around a focal point `(fx, fy)` measured relative to the stage center. */
  const zoomAtPoint = useCallback(
    (nextScale: number, fx: number, fy: number) => {
      const prev = viewRef.current;
      const s = clampScale(nextScale);
      if (s <= 1.001) {
        setView(DEFAULT_VIEW);
        return;
      }
      const ratio = s / prev.scale;
      const tx = fx - (fx - prev.tx) * ratio;
      const ty = fy - (fy - prev.ty) * ratio;
      setView(clampView(s, tx, ty));
    },
    [clampView],
  );

  const zoomBy = useCallback(
    (delta: number) => {
      const prev = viewRef.current;
      setView(clampView(prev.scale + delta, prev.tx * ((prev.scale + delta) / prev.scale), prev.ty * ((prev.scale + delta) / prev.scale)));
    },
    [clampView],
  );

  const resetZoom = useCallback(() => {
    setView(DEFAULT_VIEW);
  }, []);

  // Reset pan/zoom when the song or page changes.
  useEffect(() => {
    setView(DEFAULT_VIEW);
    pointersRef.current.clear();
    pinchRef.current = null;
    panRef.current = null;
    swipeRef.current = null;
    wasPinchingRef.current = false;
    setInteracting(false);
  }, [pageNumbers[0], index]);

  // Re-clamp translation when the container resizes (iPad rotation, rail toggle, Focus Mode).
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      setView((prev) => (prev.scale > 1.001 ? clampView(prev.scale, prev.tx, prev.ty) : prev));
    });
    ro.observe(stage);
    return () => ro.disconnect();
  }, [clampView]);

  // Non-passive wheel listener so Ctrl/⌘ + wheel zooms the sheet without browser page zoom.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const rect = stage.getBoundingClientRect();
      const fx = e.clientX - (rect.left + rect.width / 2);
      const fy = e.clientY - (rect.top + rect.height / 2);
      setInteracting(false);
      zoomAtPoint(viewRef.current.scale + (e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP), fx, fy);
    };
    stage.addEventListener('wheel', handleWheel, { passive: false });
    return () => stage.removeEventListener('wheel', handleWheel);
  }, [zoomAtPoint]);

  useEffect(() => {
    if (index > total - 1) setIndex(Math.max(0, total - 1));
  }, [total, index]);

  useEffect(() => {
    onPageChange?.(index, total);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, total]);

  const go = (delta: number) => setIndex((i) => Math.min(Math.max(i + delta, 0), total - 1));

  const stagePoint = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: clientX - (rect.left + rect.width / 2),
      y: clientY - (rect.top + rect.height / 2),
    };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pointers = pointersRef.current;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 2) {
      const [a, b] = Array.from(pointers.values());
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = stagePoint((a.x + b.x) / 2, (a.y + b.y) / 2);
      pinchRef.current = { dist, midX: mid.x, midY: mid.y, view: viewRef.current };
      panRef.current = null;
      swipeRef.current = null;
      wasPinchingRef.current = true;
      setInteracting(true);
      return;
    }

    if (pointers.size === 1) {
      if (viewRef.current.scale > 1.01) {
        panRef.current = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          view: viewRef.current,
          moved: false,
        };
        swipeRef.current = null;
        setInteracting(true);
      } else {
        swipeRef.current = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          moved: false,
        };
        panRef.current = null;
      }
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pointers = pointersRef.current;
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size >= 2 && pinchRef.current) {
      const [a, b] = Array.from(pointers.values());
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = stagePoint((a.x + b.x) / 2, (a.y + b.y) / 2);
      const start = pinchRef.current;
      if (start.dist > 0) {
        const nextScale = clampScale(start.view.scale * (dist / start.dist));
        const ratio = nextScale / start.view.scale;
        const tx = mid.x - (start.midX - start.view.tx) * ratio;
        const ty = mid.y - (start.midY - start.view.ty) * ratio;
        setView(clampView(nextScale, tx, ty));
      }
      return;
    }

    if (panRef.current && panRef.current.pointerId === e.pointerId) {
      const dx = e.clientX - panRef.current.startX;
      const dy = e.clientY - panRef.current.startY;
      if (Math.hypot(dx, dy) > 6) panRef.current.moved = true;
      setView(clampView(panRef.current.view.scale, panRef.current.view.tx + dx, panRef.current.view.ty + dy));
      return;
    }

    if (swipeRef.current && swipeRef.current.pointerId === e.pointerId) {
      const dx = e.clientX - swipeRef.current.startX;
      const dy = e.clientY - swipeRef.current.startY;
      if (Math.hypot(dx, dy) > 10) swipeRef.current.moved = true;
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const pointers = pointersRef.current;
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);

    if (pointers.size < 2) {
      pinchRef.current = null;
    }

    if (pointers.size === 0) {
      setInteracting(false);
    }

    if (cancelled) {
      panRef.current = null;
      swipeRef.current = null;
      if (pointers.size === 0) wasPinchingRef.current = false;
      return;
    }

    // Ignore tap/swipe immediately after a 2-finger pinch until all fingers lift.
    if (wasPinchingRef.current) {
      panRef.current = null;
      swipeRef.current = null;
      if (pointers.size === 0) wasPinchingRef.current = false;
      return;
    }

    const wasPan = panRef.current && panRef.current.pointerId === e.pointerId ? panRef.current : null;
    const wasSwipe =
      swipeRef.current && swipeRef.current.pointerId === e.pointerId ? swipeRef.current : null;
    if (wasPan) panRef.current = null;
    if (wasSwipe) swipeRef.current = null;

    if (wasSwipe && viewRef.current.scale <= 1.01) {
      const dx = e.clientX - wasSwipe.startX;
      const dy = e.clientY - wasSwipe.startY;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        go(dx < 0 ? 1 : -1);
        lastTapRef.current = null;
        return;
      }
    }

    const moved = wasPan?.moved || wasSwipe?.moved || false;
    if (!moved) {
      const now = Date.now();
      const prev = lastTapRef.current;
      if (prev && now - prev.t < 300 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 30) {
        setInteracting(false);
        if (viewRef.current.scale > 1.01) {
          resetZoom();
        } else {
          const pt = stagePoint(e.clientX, e.clientY);
          zoomAtPoint(DOUBLE_TAP_ZOOM, pt.x, pt.y);
        }
        lastTapRef.current = null;
      } else {
        lastTapRef.current = { t: now, x: e.clientX, y: e.clientY };
      }
    }
  };

  const currentPath = pageNumbers[index];
  const currentUrl = currentPath ? urls.get(currentPath) : undefined;
  const nextUrl = pageNumbers[index + 1] ? urls.get(pageNumbers[index + 1]) : undefined;
  const isZoomed = view.scale > 1.01;

  if (total === 0) {
    if (loading) {
      return (
        <div className={`grid flex-1 place-items-center text-sm text-[var(--muted-fg)] ${className}`}>
          <div className="flex flex-col items-center gap-2">
            <Loader2 size={22} className="animate-spin" />
            <span>載入樂譜中…</span>
          </div>
        </div>
      );
    }
    return (
      <div className={`grid flex-1 place-items-center text-sm text-[var(--muted-fg)] ${className}`}>
        <div className="flex flex-col items-center gap-2">
          <FileWarning size={22} />
          <span>此詩歌沒有樂譜影像</span>
        </div>
      </div>
    );
  }

  return (
    <div className={`relative flex min-h-0 flex-1 flex-col ${className}`}>
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Gesture stage: touch-action none prevents iPadOS native page zoom from fighting */}
        <div
          ref={stageRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(e) => finishPointer(e, false)}
          onPointerCancel={(e) => finishPointer(e, true)}
          style={{ touchAction: 'none' }}
          className={`relative flex min-h-0 flex-1 select-none items-center justify-center overflow-hidden ${
            hideFooter ? 'p-0.5 sm:p-1' : 'p-1'
          } ${isZoomed ? (interacting ? 'cursor-grabbing' : 'cursor-grab') : ''}`}
        >
          {currentUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={currentUrl}
              ref={imgRef}
              src={currentUrl}
              alt={`樂譜第 ${index + 1} 頁`}
              style={{
                transform: `translate3d(${view.tx}px, ${view.ty}px, 0) scale(${view.scale})`,
                transformOrigin: 'center center',
                transition: interacting ? 'none' : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
                willChange: isZoomed || interacting ? 'transform' : undefined,
              }}
              className={`sheet-img max-h-full max-w-full select-none rounded-md object-contain motion-reduce:transition-none ${
                dark ? 'bg-white shadow-[0_0_0_1px_rgba(255,255,255,0.08)]' : 'bg-white shadow-sm'
              }`}
              draggable={false}
            />
          ) : (
            <div className="text-sm text-[var(--muted-fg)]">載入第 {index + 1} 頁…</div>
          )}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {nextUrl ? <img src={nextUrl} alt="" className="hidden" aria-hidden /> : null}
        </div>

        {/* Fixed overlay controls kept outside the gesture stage so panning never moves them */}
        {total > 1 ? (
          <>
            <button
              type="button"
              onClick={() => go(-1)}
              disabled={index === 0}
              aria-label="上一頁"
              className="absolute left-1 top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/35 p-2 text-white backdrop-blur transition-opacity disabled:opacity-0 sm:left-3 [@media(pointer:fine)]:left-11"
            >
              <ChevronLeft size={22} />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              disabled={index >= total - 1}
              aria-label="下一頁"
              className="absolute right-1 top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/35 p-2 text-white backdrop-blur transition-opacity disabled:opacity-0 sm:right-3"
            >
              <ChevronRight size={22} />
            </button>
          </>
        ) : null}

        {isZoomed ? (
          <button
            type="button"
            onClick={resetZoom}
            aria-label="重設縮放"
            className="absolute left-2 top-2 z-20 hidden items-center gap-1 rounded-full bg-black/60 px-2.5 py-1.5 font-mono text-xs text-white backdrop-blur [@media(pointer:coarse)]:flex"
          >
            {Math.round(view.scale * 100)}% · 重設
          </button>
        ) : null}

        {/* Zoom rail: pinned to the left edge for pointer-fine devices */}
        <div className="pointer-events-auto absolute left-1 top-1/2 z-10 hidden -translate-y-1/2 flex-col items-center gap-0.5 rounded-full bg-black/40 p-1 text-white shadow-lg backdrop-blur [@media(pointer:fine)]:flex">
          <button
            type="button"
            onClick={() => zoomBy(ZOOM_STEP)}
            disabled={view.scale >= ZOOM_MAX}
            aria-label="放大"
            title="放大（Ctrl + 滾輪亦可）"
            className="grid h-7 w-7 place-items-center rounded-full hover:bg-white/20 disabled:opacity-30"
          >
            <Plus size={15} />
          </button>
          <span className="min-w-7 py-0.5 text-center font-mono text-[10px] tabular-nums leading-none opacity-90">
            {Math.round(view.scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => zoomBy(-ZOOM_STEP)}
            disabled={view.scale <= ZOOM_MIN}
            aria-label="縮小"
            title="縮小（Ctrl + 滾輪亦可）"
            className="grid h-7 w-7 place-items-center rounded-full hover:bg-white/20 disabled:opacity-30"
          >
            <Minus size={15} />
          </button>
          <span className="my-0.5 h-px w-4 bg-white/25" />
          <button
            type="button"
            onClick={resetZoom}
            disabled={!isZoomed}
            aria-label="重設縮放"
            title="重設為填滿"
            className="grid h-7 w-7 place-items-center rounded-full hover:bg-white/20 disabled:opacity-30"
          >
            <Maximize2 size={14} />
          </button>
        </div>
      </div>

      {total > 1 && !hideFooter ? (
        <div className="flex items-center justify-center gap-2 pt-1">
          <Button variant="ghost" size="sm" onClick={() => go(-1)} disabled={index === 0}>
            <ChevronLeft size={14} /> 上一頁
          </Button>
          <span className="min-w-16 text-center font-mono text-xs text-[var(--muted-fg)]">
            {index + 1} / {total}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => go(1)}
            disabled={index >= total - 1}
          >
            下一頁 <ChevronRight size={14} />
          </Button>
        </div>
      ) : null}
    </div>
  );
}
