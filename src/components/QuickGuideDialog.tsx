'use client';

import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle, Keyboard, ListMusic, Music2, Radio, WifiOff, X } from 'lucide-react';
import { Button } from './ui';

export function QuickGuideDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[170] grid place-items-center bg-black/50 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="使用指南"
        className="max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-2xl"
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <HelpCircle size={17} className="text-[var(--accent)]" />
            Sync Worship 快速指南
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉"
            className="grid h-8 w-8 place-items-center rounded-lg text-[var(--muted-fg)] hover:bg-[var(--soft)]"
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-4 text-xs leading-relaxed">
          <section className="space-y-2 rounded-xl bg-[var(--soft)]/60 p-3.5">
            <p className="font-semibold text-[var(--fg)]">三步上台同步</p>
            <div className="flex items-start gap-2 text-[var(--muted-fg)]">
              <Music2 size={14} className="mt-0.5 shrink-0 text-[var(--accent)]" />
              <p>
                <span className="font-medium text-[var(--fg)]">1. 詩歌庫：</span>
                上傳 PDF 或相片（自動轉 WebP 並嘗試 OCR 歌詞與和弦）。
              </p>
            </div>
            <div className="flex items-start gap-2 text-[var(--muted-fg)]">
              <ListMusic size={14} className="mt-0.5 shrink-0 text-[var(--accent)]" />
              <p>
                <span className="font-medium text-[var(--fg)]">2. 敬拜清單：</span>
                排定歌序、調性、BPM、段落 Flow 與過場指示。
              </p>
            </div>
            <div className="flex items-start gap-2 text-[var(--muted-fg)]">
              <Radio size={14} className="mt-0.5 shrink-0 text-[var(--accent)]" />
              <p>
                <span className="font-medium text-[var(--fg)]">3. 舞台模式：</span>
                按「推送」即時通知全隊切換歌曲；每部裝置可獨立升／降調與調整字體大小。
              </p>
            </div>
          </section>

          <section className="space-y-1.5">
            <p className="font-semibold text-[var(--fg)]">和弦輸入語法</p>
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
          </section>

          <section className="flex items-start gap-2 text-[var(--muted-fg)]">
            <WifiOff size={14} className="mt-0.5 shrink-0 text-[var(--accent)]" />
            <p>
              <span className="font-medium text-[var(--fg)]">離線與共用帳號：</span>
              開啟清單時會自動快取當次樂譜影像，現場斷網仍可瀏覽；在「設定」命名每部裝置，即可辨識推送來源。
            </p>
          </section>

          <section className="flex items-start gap-2 text-[var(--muted-fg)]">
            <Keyboard size={14} className="mt-0.5 shrink-0 text-[var(--accent)]" />
            <p>
              <span className="font-medium text-[var(--fg)]">舞台快捷鍵：</span>
              ← → / PageUp PageDown / Space 切歌 · C 和弦 · D 深色 · F 全螢幕
            </p>
          </section>
        </div>

        <div className="mt-5 flex justify-end">
          <Button variant="primary" onClick={onClose}>
            知道了
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
