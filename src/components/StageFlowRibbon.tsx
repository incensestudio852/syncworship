'use client';

import { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ListItem } from '@/lib/supabase';
import { dynamicBand } from '@/lib/setlist';

/**
 * Horizontally scrollable arrangement cue ribbon for Stage Mode (Direction C).
 *
 * Designed for long multi-section worship sets without pushing the sheet down
 * into narrow strips: chips stay in a single non-wrapping horizontal scroller,
 * center the active cue smoothly on tap, and surface its remark in one compact
 * line beneath.
 */
export function StageFlowRibbon({
  item,
  activeIdx,
  onSelectIdx,
  onHide,
}: {
  item: ListItem;
  activeIdx: number;
  onSelectIdx: (idx: number) => void;
  onHide?: () => void;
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
  const nextStep = flow[safeIdx + 1];
  const nextLabel = nextStep
    ? `${nextStep.section}${nextStep.count && nextStep.count > 1 ? `x${nextStep.count}` : ''}`
    : '';
  const showNextPreview = Boolean(nextLabel && activeRemark.length <= 24);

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
          {showNextPreview ? (
            <span className="ml-1.5 text-[var(--muted-fg)]">
              → <span className="font-medium text-[var(--fg)]">{nextLabel}</span>
            </span>
          ) : null}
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
}
