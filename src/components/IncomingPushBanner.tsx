'use client';

import { Radio, X } from 'lucide-react';

/**
 * Receiver-side broadcast offer.
 *
 * A push from another device never takes over this screen. It drops in just
 * below the status strip, horizontally centred, as a small pill: a compact icon,
 * the song, and one small 切換 button. The sheet below stays readable, and the
 * receiver decides when to switch.
 */
/**
 * Song names are usually under ~12 characters, so the pill caps the field there.
 * Longer titles are cut with an ellipsis rather than widening the banner; the
 * full name remains available as a tooltip and in the list sidebar.
 */
const TITLE_MAX = 12;

function truncateTitle(title: string): string {
  const t = title.trim();
  return t.length <= TITLE_MAX ? `《${t}》` : `《${t.slice(0, TITLE_MAX)}…》`;
}

export function IncomingPushBanner({
  title,
  by,
  onAccept,
  onDismiss,
}: {
  title: string;
  by: string;
  onAccept: () => void;
  onDismiss: () => void;
}) {
  return (
    <div
      className="pointer-events-auto absolute bottom-[calc(3.75rem+env(safe-area-inset-bottom))] left-1/2 z-40 flex w-max max-w-[min(92vw,360px)] -translate-x-1/2 items-center gap-2 rounded-2xl border border-[var(--live)]/40 bg-[var(--live-soft)]/97 py-1.5 pl-2 pr-1.5 shadow-lg backdrop-blur"
      role="status"
      aria-live="polite"
      aria-label="收到推送"
    >
      <button
        onClick={onDismiss}
        aria-label="留在目前詩歌"
        className="order-last grid h-8 w-8 shrink-0 place-items-center rounded-full text-[var(--live)]/75 hover:bg-[var(--live)]/15"
      >
        <X size={15} />
      </button>

      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--live)] text-white">
        <Radio size={14} />
      </span>

      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-semibold leading-tight" title={title}>
          {truncateTitle(title)}
        </p>
        <p className="truncate text-xs leading-tight text-[var(--live)]/85">由 {by} 推送</p>
      </div>

      <button
        onClick={onAccept}
        className="min-h-[34px] shrink-0 rounded-full bg-[var(--live)] px-3 text-[13px] font-semibold text-white hover:brightness-110"
      >
        切換
      </button>
    </div>
  );
}
