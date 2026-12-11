'use client';

import { memo, useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, Pin, X } from 'lucide-react';
import type { ListItem } from '@/lib/supabase';
import { dynamicBand, transitionLabel } from '@/lib/setlist';

/**
 * Horizontally scrollable arrangement cue ribbon for Stage Mode (Direction C).
 *
 * Designed for long multi-section worship sets without pushing the sheet down
 * into narrow strips: chips stay in a single non-wrapping horizontal scroller,
 * center the active cue smoothly on tap, and surface its remark in one compact
 * line beneath.
 */
export const StageFlowRibbon = memo(function StageFlowRibbon({
  item,
  activeIdx,
  onSelectIdx,
  onHide,
  expanded = false,
  onToggleExpand,
}: {
  item: ListItem;
  activeIdx: number;
  onSelectIdx: (idx: number) => void;
  onHide?: () => void;
  expanded?: boolean;
  onToggleExpand?: () => void;
}) {
  const flow = item.flow ?? [];
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const chipRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    const el = chipRefs.current[activeIdx];
    if (el) {
      el.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    }
  }, [activeIdx, item.id]);

  if (!flow.length) return null;

  const safeIdx = Math.min(Math.max(activeIdx, 0), flow.length - 1);
  const activeStep = flow[safeIdx];
  const activeBand = dynamicBand(activeStep?.dynamic);
  const activeLabel = activeStep
    ? `${activeStep.section}${activeStep.count && activeStep.count > 1 ? `x${activeStep.count}` : ''}`
    : '';
  const activeRemark = activeStep?.remark?.trim() || item.notes?.trim() || '';

  const scrollByStep = (dir: -1 | 1) => {
    scrollerRef.current?.scrollBy({ left: dir * 200, behavior: 'smooth' });
  };

  return (
    <div className="shrink-0 border-b border-[var(--border)] bg-[var(--card)] px-2 py-1 sm:px-3">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => scrollByStep(-1)}
          aria-label="向左捲動段落"
          className="hidden h-9 w-8 shrink-0 place-items-center rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--muted-fg)] hover:bg-[var(--soft)] hover:text-[var(--fg)] sm:grid"
        >
          <ChevronLeft size={16} />
        </button>

        <div className="relative min-w-0 flex-1 overflow-hidden">
          <div
            ref={scrollerRef}
            role="tablist"
            aria-label="段落流程"
            className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pr-5 scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {flow.map((step, i) => {
              const band = dynamicBand(step.dynamic);
              const label = `${step.section}${step.count && step.count > 1 ? `x${step.count}` : ''}`;
              const selected = i === safeIdx;
              return (
                <button
                  key={`cue-${i}-${step.section}`}
                  ref={(node) => {
                    chipRefs.current[i] = node;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => onSelectIdx(i)}
                  className={`flex min-h-[36px] min-w-[52px] shrink-0 flex-col justify-center gap-1 rounded-lg border px-2 py-1 transition-colors sm:min-h-[38px] ${
                    selected
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--soft)]'
                  }`}
                >
                  <span className="flex items-center justify-between gap-1.5 whitespace-nowrap text-[13px] font-semibold leading-none text-[var(--fg)]">
                    <span>{label}</span>
                    {step.dynamic ? (
                      <span className={`font-mono tabular-nums ${band.text}`}>{step.dynamic}</span>
                    ) : null}
                  </span>
                  <span className={`h-[3px] w-full rounded-full ${band.swatch}`} />
                </button>
              );
            })}
          </div>
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-0 w-5 bg-gradient-to-r from-transparent to-[var(--card)]"
          />
        </div>

        <button
          type="button"
          onClick={() => scrollByStep(1)}
          aria-label="向右捲動段落"
          className="hidden h-9 w-8 shrink-0 place-items-center rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--muted-fg)] hover:bg-[var(--soft)] hover:text-[var(--fg)] sm:grid"
        >
          <ChevronRight size={16} />
        </button>

        {onToggleExpand ? (
          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={expanded}
            className={`hidden h-9 shrink-0 items-center rounded-lg border px-2.5 text-[13px] font-semibold whitespace-nowrap transition-colors md:inline-flex ${
              expanded
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] hover:bg-[var(--soft)]'
            }`}
          >
            全覽
          </button>
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-2 pt-1 text-[13px] leading-snug">
        <p className="min-w-0 flex-1 truncate text-[var(--fg)]">
          <span className="font-semibold">{activeLabel}</span>
          {activeStep?.dynamic ? (
            <span className={`ml-1 font-mono tabular-nums ${activeBand.text}`}>
              ({activeStep.dynamic}
              {activeBand.label ? ` ${activeBand.label}` : ''})
            </span>
          ) : null}
          {activeRemark ? <span className="text-[var(--muted-fg)]">：{activeRemark}</span> : null}
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <span className="font-mono text-xs tabular-nums text-[var(--muted-fg)]">
            {safeIdx + 1}/{flow.length}
          </span>
        {onHide ? (
          <button
            type="button"
            onClick={onHide}
            className="rounded px-1.5 py-0.5 text-xs font-medium text-[var(--muted-fg)] hover:bg-[var(--soft)] hover:text-[var(--fg)] sm:hidden"
          >
            收合
          </button>
        ) : null}
      </div>
    </div>
  </div>
);
});

/**
 * Expanded vertical arrangement flow panel for iPad & Desktop Stage Mode.
 * - `dock`: compact right-hand sidebar (`w-56` / `lg:w-60`) for Landscape / Desktop,
 *   replacing the top ribbon to keep full vertical height for the chord sheet.
 * - `popover`: right-anchored `240px` vertical overlay for Portrait tablets.
 */
export const StageFlowPanel = memo(function StageFlowPanel({
  item,
  activeIdx,
  onSelectIdx,
  variant,
  pinned = false,
  onTogglePin,
  onCollapse,
  onHide,
}: {
  item: ListItem;
  activeIdx: number;
  onSelectIdx: (idx: number) => void;
  variant: 'dock' | 'popover';
  pinned?: boolean;
  onTogglePin?: () => void;
  onCollapse: () => void;
  onHide?: () => void;
}) {
  const flow = item.flow ?? [];
  const rowRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const safeIdx = flow.length ? Math.min(Math.max(activeIdx, 0), flow.length - 1) : 0;

  useEffect(() => {
    const el = rowRefs.current[safeIdx];
    if (el) {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [safeIdx, item.id]);

  if (!flow.length) return null;

  const trans = transitionLabel(item.transition);
  const songNotes = item.notes?.trim() || '';
  const transLine = [trans, item.transition_note?.trim() || ''].filter(Boolean).join(' · ');

  const rows = (
    <div className="min-h-0 flex-1 divide-y divide-[var(--border)] overflow-y-auto">
      {flow.map((step, i) => {
        const band = dynamicBand(step.dynamic);
        const label = `${step.section}${step.count && step.count > 1 ? `x${step.count}` : ''}`;
        const selected = i === safeIdx;
        const remark = step.remark?.trim() || '';
        return (
          <button
            key={`panel-cue-${i}-${step.section}`}
            ref={(node) => {
              rowRefs.current[i] = node;
            }}
            type="button"
            onClick={() => {
              onSelectIdx(i);
              if (variant === 'popover' && !pinned) onCollapse();
            }}
            className={`flex w-full items-stretch gap-2 px-2.5 py-1.5 text-left transition-colors ${
              selected ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--hover)]'
            }`}
          >
            <span className={`w-[3.5px] shrink-0 rounded-full ${band.swatch}`} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center justify-between gap-1.5 text-[13px] font-semibold leading-tight text-[var(--fg)]">
                <span className="truncate">{label}</span>
                {step.dynamic ? (
                  <span
                    className={`shrink-0 whitespace-nowrap font-mono text-xs font-semibold tabular-nums ${band.text}`}
                  >
                    {step.dynamic}
                    {band.label ? ` ${band.label}` : ''}
                  </span>
                ) : null}
              </span>
              {remark ? (
                <span
                  className={`mt-0.5 block text-xs leading-snug ${
                    selected ? 'whitespace-normal text-[var(--fg)]' : 'truncate text-[var(--muted-fg)]'
                  }`}
                >
                  {remark}
                </span>
              ) : null}
            </span>
          </button>
        );
      })}
    </div>
  );

  const footer =
    transLine || songNotes ? (
      <div className="space-y-0.5 border-t border-[var(--border)] bg-[var(--bg)]/70 px-2.5 py-1.5 text-xs leading-snug text-[var(--muted-fg)]">
        {transLine ? (
          <p className="truncate">
            <span className="font-semibold text-[var(--fg)]">接：</span>
            {transLine}
          </p>
        ) : null}
        {songNotes ? (
          <p className="line-clamp-2">
            <span className="font-semibold text-[var(--fg)]">註：</span>
            {songNotes}
          </p>
        ) : null}
      </div>
    ) : null;

  if (variant === 'dock') {
    return (
      <aside
        aria-label="段落流程全覽"
        className="hidden w-56 shrink-0 flex-col border-l border-[var(--border)] bg-[var(--card)] md:flex lg:w-60"
      >
        <div className="flex items-center justify-between gap-1.5 border-b border-[var(--border)] px-2.5 py-1.5 text-[13px] font-semibold">
          <span className="truncate">流程 ({flow.length})</span>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={onCollapse}
              className="h-7 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 text-xs font-semibold text-[var(--fg)] transition-colors hover:bg-[var(--soft)]"
            >
              橫帶
            </button>
            {onHide ? (
              <button
                type="button"
                onClick={onHide}
                aria-label="隱藏流程"
                className="grid h-7 w-7 place-items-center rounded-md text-[var(--muted-fg)] transition-colors hover:bg-[var(--soft)] hover:text-[var(--fg)]"
              >
                <X size={14} />
              </button>
            ) : null}
          </div>
        </div>
        {rows}
        {footer}
      </aside>
    );
  }

  return (
    <>
      {!pinned ? (
        <div className="absolute inset-0 z-20 bg-black/15" onClick={onCollapse} aria-hidden />
      ) : null}
      <div
        role="dialog"
        aria-label="段落流程全覽"
        className="absolute right-2.5 top-1.5 z-30 flex max-h-[calc(100%-12px)] w-60 max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-xl"
      >
        <div className="flex items-center justify-between gap-1 border-b border-[var(--border)] px-2.5 py-1.5 text-[13px] font-semibold">
          <span className="truncate">流程 ({flow.length})</span>
          <div className="flex shrink-0 items-center gap-1">
            {onTogglePin ? (
              <button
                type="button"
                onClick={onTogglePin}
                aria-pressed={pinned}
                className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs font-semibold transition-colors ${
                  pinned
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] hover:bg-[var(--soft)]'
                }`}
              >
                <Pin size={11} />
                釘選
              </button>
            ) : null}
            <button
              type="button"
              onClick={onCollapse}
              className="h-7 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 text-xs font-semibold text-[var(--fg)] transition-colors hover:bg-[var(--soft)]"
            >
              收合
            </button>
          </div>
        </div>
        {rows}
        {footer}
      </div>
    </>
  );
});
