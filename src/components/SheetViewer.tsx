'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, FileWarning, Loader2, Maximize2, Minus, Plus } from 'lucide-react';
import { Button } from './ui';

/**
 * Page-image viewer: flip buttons + swipe, preloads page n+1.
 * Sits inside a fixed-height flex area so page images letterbox.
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

  /**
   * Zoom is stored as a multiplier of the fitted size, so 1 means "fill the
   * available area" at any window size. Capped at 3x: past that the image is
   * upscaled beyond its rendered resolution and only gets blurry.
   */
  const ZOOM_MIN = 1;
  const ZOOM_MAX = 3;
  const ZOOM_STEP = 0.25;
  const [zoom, setZoom] = useState(1);
  /** Natural size that fills the viewport at zoom 1, measured from the image. */
  const [fit, setFit] = useState<{ w: number; h: number } | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  // Reset when the song or page changes so the next sheet opens fitted, and
  // drop the cached measurement — reusing the previous page's size would scale
  // a differently-shaped page from the wrong baseline.
  useEffect(() => {
    setZoom(1);
    setFit(null);
  }, [pageNumbers[0], index]);

  const clamp = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100));
  const zoomBy = (d: number) => setZoom((z) => clamp(z + d));

  /** Ctrl/⌘ + wheel, the gesture people already use on sheet readers. */
  const onWheel = (e: React.WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    zoomBy(e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP);
  };
  const startX = useRef<number | null>(null);
  const startY = useRef<number | null>(null);
  const touchMovedRef = useRef(false);
  const lastTapRef = useRef<{ t: number; x: number; y: number } | null>(null);
  const pinchRef = useRef<{ dist: number; zoom: number } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (index > total - 1) setIndex(Math.max(0, total - 1));
  }, [total, index]);

  useEffect(() => {
    onPageChange?.(index, total);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, total]);

  const go = (delta: number) => setIndex((i) => Math.min(Math.max(i + delta, 0), total - 1));

  const currentPath = pageNumbers[index];
  const currentUrl = currentPath ? urls.get(currentPath) : undefined;
  const nextUrl = pageNumbers[index + 1] ? urls.get(pageNumbers[index + 1]) : undefined;

  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY,
      );
      pinchRef.current = { dist, zoom };
      startX.current = null;
      startY.current = null;
      touchMovedRef.current = true;
      return;
    }
    if (e.touches.length === 1) {
      touchMovedRef.current = false;
      startY.current = e.touches[0].clientY;
      startX.current = e.touches[0].clientX;
    }
  };
  const onTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchRef.current) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY,
      );
      if (pinchRef.current.dist > 0) {
        setZoom(clamp(pinchRef.current.zoom * (dist / pinchRef.current.dist)));
      }
      return;
    }
    if (e.touches.length === 1 && startX.current !== null && startY.current !== null) {
      if (
        Math.hypot(e.touches[0].clientX - startX.current, e.touches[0].clientY - startY.current) > 10
      ) {
        touchMovedRef.current = true;
      }
    }
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (pinchRef.current) {
      if (e.touches.length < 2) {
        pinchRef.current = null;
        startX.current = null;
        startY.current = null;
      }
      return;
    }
    const touch = e.changedTouches[0];
    if (zoom <= 1 && startX.current !== null && touch) {
      const dx = touch.clientX - startX.current;
      startX.current = null;
      startY.current = null;
      if (Math.abs(dx) > 55) {
        go(dx < 0 ? 1 : -1);
        return;
      }
    }
    startX.current = null;
    startY.current = null;
    if (!touchMovedRef.current && touch) {
      const now = Date.now();
      const prev = lastTapRef.current;
      if (prev && now - prev.t < 300 && Math.hypot(touch.clientX - prev.x, touch.clientY - prev.y) < 30) {
        setZoom((z) => (z > 1 ? 1 : 1.75));
        lastTapRef.current = null;
      } else {
        lastTapRef.current = { t: now, x: touch.clientX, y: touch.clientY };
      }
    }
  };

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
    <div
      ref={containerRef}
      className={`relative flex min-h-0 flex-1 flex-col ${className}`}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
    >
      <div
        className={`relative flex min-h-0 flex-1 items-center justify-center ${
          hideFooter ? 'p-0.5 sm:p-1' : 'p-1'
        } ${zoom > 1 ? 'overflow-auto' : 'overflow-hidden'}`}
        onWheel={onWheel}
      >
        {currentUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={currentUrl}
            ref={imgRef}
            src={currentUrl}
            alt={`樂譜第 ${index + 1} 頁`}
            onLoad={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setFit({ w: r.width, h: r.height });
            }}
            // Zoom scales the ALREADY-FITTED box rather than setting a
            // percentage width. A percentage width alone left max-height in
            // charge, so the image grew wider but object-contain shrank the
            // artwork back to the same visible size — only the padding changed.
            style={
              zoom > 1 && fit
                ? { width: fit.w * zoom, height: fit.h * zoom, maxWidth: 'none', maxHeight: 'none' }
                : undefined
            }
            className={`sheet-img select-none object-contain rounded-md ${
              zoom > 1 ? '' : 'max-h-full max-w-full'
            } ${dark ? 'bg-white shadow-[0_0_0_1px_rgba(255,255,255,0.08)]' : 'bg-white shadow-sm'}`}
            draggable={false}
          />
        ) : (
          <div className="text-sm text-[var(--muted-fg)]">載入第 {index + 1} 頁…</div>
        )}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {nextUrl ? <img src={nextUrl} alt="" className="hidden" aria-hidden /> : null}

        {total > 1 ? (
          <>
            <button
              onClick={() => go(-1)}
              disabled={index === 0}
              aria-label="上一頁"
              className="absolute left-1 top-1/2 -translate-y-1/2 rounded-full bg-black/35 p-2 text-white backdrop-blur transition-opacity disabled:opacity-0 sm:left-3 [@media(pointer:fine)]:left-11"
            >
              <ChevronLeft size={22} />
            </button>
            <button
              onClick={() => go(1)}
              disabled={index >= total - 1}
              aria-label="下一頁"
              className="absolute right-1 top-1/2 -translate-y-1/2 rounded-full bg-black/35 p-2 text-white backdrop-blur transition-opacity disabled:opacity-0 sm:right-3"
            >
              <ChevronRight size={22} />
            </button>
          </>
        ) : null}

        {zoom > 1 ? (
          <button
            type="button"
            onClick={() => setZoom(1)}
            aria-label="重設縮放"
            className="absolute left-2 top-2 z-20 hidden items-center gap-1 rounded-full bg-black/55 px-2.5 py-1 font-mono text-[11px] text-white backdrop-blur [@media(pointer:coarse)]:flex"
          >
            {Math.round(zoom * 100)}% · 重設
          </button>
        ) : null}

        {/* Zoom rail: pinned to the left edge like a sheet-music reader.
            `pointer-fine` keeps it off phones and iPads, where the sheet is
            already edge-to-edge and a rail would cover the music. */}
        <div className="pointer-events-auto absolute left-1 top-1/2 z-10 hidden -translate-y-1/2 flex-col items-center gap-0.5 rounded-full bg-black/40 p-1 text-white shadow-lg backdrop-blur [@media(pointer:fine)]:flex">
          <button
            onClick={() => zoomBy(ZOOM_STEP)}
            disabled={zoom >= ZOOM_MAX}
            aria-label="放大"
            title="放大（Ctrl + 滾輪亦可）"
            className="grid h-7 w-7 place-items-center rounded-full hover:bg-white/20 disabled:opacity-30"
          >
            <Plus size={15} />
          </button>
          <span className="min-w-7 py-0.5 text-center font-mono text-[10px] tabular-nums leading-none opacity-90">
            {Math.round(zoom * 100)}%
          </span>
          <button
            onClick={() => zoomBy(-ZOOM_STEP)}
            disabled={zoom <= ZOOM_MIN}
            aria-label="縮小"
            title="縮小（Ctrl + 滾輪亦可）"
            className="grid h-7 w-7 place-items-center rounded-full hover:bg-white/20 disabled:opacity-30"
          >
            <Minus size={15} />
          </button>
          <span className="my-0.5 h-px w-4 bg-white/25" />
          <button
            onClick={() => setZoom(1)}
            disabled={zoom === 1}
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
