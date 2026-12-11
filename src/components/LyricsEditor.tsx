'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  chordBeforeCaret,
  chordsForKey,
  insertChordAt,
  insertChordBlock,
  insertSectionAt,
  removeChordBeforeCaret,
  selectionRectInTextarea,
} from '@/lib/chordEntry';
import { ChordPanel } from '@/components/ChordPanel';
import { ChordToolbar } from '@/components/ChordToolbar';
import { ChordSelectionBubble } from '@/components/ChordSelectionBubble';
import { ChordLyrics } from '@/components/ChordLyrics';
import { HelpCircle } from 'lucide-react';

/**
 * The lyrics field, shared by "new song" and "edit song".
 *
 * Both pages previously had their own bare <textarea>, which meant the chord
 * tooling lived in one of them and not the other. Keeping the field in one
 * component is what stops that drift: a feature added here appears in both.
 *
 * Chord entry has three routes, deliberately:
 *  1. Desktop panel beside the field — pick the key once, click chords.
 *  2. Mobile toolbar above the field — the keyboard covers anything below.
 *  3. Selection bubble — put a chord on a word already written.
 * Plus the ```chords block for charts that need two chords over one word.
 *
 * Two `[`-triggered ideas were tried and dropped: a chip row and auto-inserting
 * the closing bracket. Both fought typing, and the always-present toolbar
 * covers the same need without moving the caret under the user.
 */
export function LyricsEditor({
  value,
  onChange,
  songKey,
  rows = 12,
}: {
  value: string;
  onChange: (next: string) => void;
  /** Song's original key, used to pre-load the chord set. */
  songKey: string;
  rows?: number;
}) {
  const elRef = useRef<HTMLTextAreaElement | null>(null);
  /** Latest syncSelection, so the document listener need not re-bind. */
  const syncSelectionRef = useRef<() => void>(() => {});
  const [selAnchor, setSelAnchor] = useState<{ x: number; y: number } | null>(null);
  const [currentChord, setCurrentChord] = useState<string | null>(null);
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');

  const chords = useMemo(() => chordsForKey(songKey || 'G'), [songKey]);

  /** Inline chord-syntax help popover (moved from global QuickGuideDialog). */
  const [showChordHelp, setShowChordHelp] = useState(false);
  const chordHelpRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!showChordHelp) return;
    const onDown = (e: PointerEvent) => {
      if (chordHelpRef.current && !chordHelpRef.current.contains(e.target as Node)) {
        setShowChordHelp(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowChordHelp(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [showChordHelp]);

  /** Write text + restore caret. Shared by every insertion route. */
  const commit = useCallback(
    (next: { text: string; caret: number }) => {
      onChange(next.text);
      setSelAnchor(null);
      requestAnimationFrame(() => {
        const node = elRef.current;
        if (!node) return;
        node.focus();
        node.setSelectionRange(next.caret, next.caret);
        setCurrentChord(chordBeforeCaret(next.text, next.caret));
      });
    },
    [onChange],
  );

  const applyChord = useCallback(
    (chord: string | null) => {
      const el = elRef.current;
      if (!el) return;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      if (chord === null) {
        const removed = removeChordBeforeCaret(value, start);
        if (removed) commit(removed);
        return;
      }
      commit(insertChordAt(value, start, end, chord));
    },
    [value, commit],
  );

  const applySection = useCallback(
    (label: string) => {
      const caret = elRef.current?.selectionStart ?? value.length;
      commit(insertSectionAt(value, caret, label));
    },
    [value, commit],
  );

  const applyBlock = useCallback(() => {
    const el = elRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? start;
    commit(insertChordBlock(value, start, end));
  }, [value, commit]);

  /**
   * Selection can change without `onSelect` firing — notably on a mouse drag in
   * Safari, and on iOS when the selection handles are moved. `selectionchange`
   * on the document is the dependable signal, so it drives the bubble instead.
   */
  useEffect(() => {
    const onSelectionChange = () => {
      const el = elRef.current;
      if (!el || document.activeElement !== el) return;
      syncSelectionRef.current();
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, []);

  const syncSelection = useCallback(() => {
    const el = elRef.current;
    if (!el) return;
    const { selectionStart, selectionEnd } = el;
    setCurrentChord(chordBeforeCaret(value, selectionStart));
    if (selectionStart === selectionEnd) {
      setSelAnchor(null);
      return;
    }
    const rect = selectionRectInTextarea(el, selectionStart, selectionEnd);
    setSelAnchor(rect ? { x: rect.right, y: rect.top } : null);
  }, [value]);

  syncSelectionRef.current = syncSelection;

  return (
    <div className="flex items-start gap-4">
      <div className="min-w-0 flex-1">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-medium text-[var(--muted-fg)]">歌詞</span>
            <div className="relative" ref={chordHelpRef}>
              <button
                type="button"
                onClick={() => setShowChordHelp((v) => !v)}
                aria-label="和弦語法說明"
                aria-expanded={showChordHelp}
                className="grid h-7 w-7 place-items-center rounded-md text-[var(--muted-fg)] transition-colors hover:bg-[var(--soft)] hover:text-[var(--accent)]"
              >
                <HelpCircle size={14} />
              </button>
              {showChordHelp ? (
                <div className="absolute left-0 top-8 z-50 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-[var(--border)] bg-[var(--card)] p-3 text-xs leading-relaxed shadow-lg">
                  <p className="mb-1.5 font-semibold text-[var(--fg)]">和弦輸入語法</p>
                  <p className="text-[var(--muted-fg)]">
                    行內寫法：把和弦放在對應字前，例如{' '}
                    <code className="rounded bg-[var(--soft)] px-1 py-0.5 font-mono text-[11px] text-[var(--fg)]">
                      [G]奇異恩典 [C]何等甘[G]甜
                    </code>
                    ；一字多和弦可用{' '}
                    <code className="rounded bg-[var(--soft)] px-1 py-0.5 font-mono text-[11px] text-[var(--fg)]">
                      ```chords
                    </code>{' '}
                    對齊區塊。
                  </p>
                </div>
              ) : null}
            </div>
          </div>
          <div className="flex shrink-0 rounded-full bg-[var(--soft)] p-0.5 text-[11px]">
            {(
              [
                ['edit', '編輯'],
                ['preview', '預覽'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setMode(k);
                  if (k === 'preview') setSelAnchor(null);
                }}
                className={`rounded-full px-2.5 py-0.5 transition-colors ${
                  mode === k ? 'bg-[var(--card)] font-medium text-[var(--fg)] shadow-sm' : 'text-[var(--muted-fg)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {mode === 'preview' ? (
          <div className="min-h-[240px] rounded-xl border border-[var(--border)] bg-[var(--card)] p-3.5">
            <ChordLyrics lyrics={value} showChords={true} />
          </div>
        ) : (
          <>
            <ChordToolbar
              initialKey={songKey || 'G'}
              onInsert={(c) => applyChord(c)}
              onInsertSection={applySection}
              onInsertBlock={applyBlock}
            />

            <textarea
              ref={elRef}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              onSelect={syncSelection}
              onKeyUp={syncSelection}
              // `onSelect` alone misses mouse drags in some browsers; mouseup and
              // touchend are the reliable commit points for a handle/drag selection.
              onMouseUp={syncSelection}
              onTouchEnd={syncSelection}
              rows={rows}
              placeholder={'和弦寫在音節前：[G]奇異恩典 [C]何等甘[G]甜\n用上方的和弦列，或直接輸入 [G]'}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--card)] p-3 font-mono text-[13px] leading-relaxed outline-none focus:border-[var(--accent)]"
            />

            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--muted-fg)]">
              <span>選取文字可直接加上和弦。</span>
              <button
                type="button"
                onClick={applyBlock}
                className="underline underline-offset-2 hover:text-[var(--accent)]"
              >
                或插入和弦區塊
              </button>
            </div>
          </>
        )}
      </div>

      {/* Desktop: panel beside the field, so chords never cover the lyrics.
          Hidden below lg, where the toolbar above the field takes over. */}
      {mode === 'edit' ? (
        <ChordPanel
          initialKey={songKey || 'G'}
          onInsert={(c) => applyChord(c)}
          onInsertSection={applySection}
          onInsertBlock={applyBlock}
        />
      ) : null}

      {mode === 'edit' && selAnchor ? (
        <ChordSelectionBubble
          anchor={selAnchor}
          chords={chords}
          currentChord={currentChord}
          onInsert={(c) => applyChord(c)}
          onClose={() => setSelAnchor(null)}
        />
      ) : null}
    </div>
  );
}
