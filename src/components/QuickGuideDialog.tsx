'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  HelpCircle,
  Keyboard,
  ListMusic,
  Music2,
  Radio,
  WifiOff,
  X,
  Fingerprint,
  ZoomIn,
  ChevronsLeftRight,
  Monitor,
} from 'lucide-react';
import { Button } from './ui';

type Tab = 'player' | 'leader';

export function QuickGuideDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('player');

  useEffect(() => {
    if (!open) return;
    try {
      setTab(localStorage.getItem('worship_user_role') === 'planner' ? 'leader' : 'player');
    } catch {
      setTab('player');
    }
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
            Sync Worship 指南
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

        {/* Tab switches */}
        <div className="mb-4 flex rounded-xl border border-[var(--border)] bg-[var(--bg)] p-0.5">
          <button
            type="button"
            onClick={() => setTab('player')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors ${
              tab === 'player'
                ? 'bg-[var(--card)] text-[var(--fg)] shadow-sm'
                : 'text-[var(--muted-fg)] hover:text-[var(--fg)]'
            }`}
          >
            <Music2 size={15} />
            <span>台上樂手</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('leader')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors ${
              tab === 'leader'
                ? 'bg-[var(--card)] text-[var(--fg)] shadow-sm'
                : 'text-[var(--muted-fg)] hover:text-[var(--fg)]'
            }`}
          >
            <Monitor size={15} />
            <span>主領／同工</span>
          </button>
        </div>

        {tab === 'player' ? <PlayerGuide /> : <LeaderGuide />}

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

function PlayerGuide() {
  return (
    <div className="space-y-2.5">
      <GuideCard
        icon={<ChevronsLeftRight size={20} />}
        title="翻歌翻頁，只改你這台"
        desc="切歌翻頁都只改你螢幕，不影響別人。按「推送」才通知全團。"
      />
      <GuideCard
        icon={<Radio size={20} />}
        title="跟隨主領推送"
        desc="主領推送新歌時，底部跳出提示。點「切換」跟隨，或關閉繼續看你螢幕。"
      />
      <GuideCard
        icon={<Fingerprint size={20} />}
        title="雙擊放大 · 雙指縮放"
        desc="雙擊指定位置放大／還原，雙指捏合縮放，放大後單指拖移。桌面 Ctrl+滾輪也行。"
      />
      <GuideCard
        icon={<ZoomIn size={20} />}
        title="歌詞模式獨立升降調"
        desc="歌詞模式點 −／＋ 改調性與字體，不影響樂譜畫面。"
      />
      <div className="mt-3 rounded-xl bg-[var(--soft)]/60 p-3">
        <p className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--fg)]">
          <Keyboard size={14} />
          舞台鍵盤快捷鍵
        </p>
        <p className="mt-1 text-xs leading-relaxed text-[var(--muted-fg)]">
          ← → / PageUp PageDown / Space 切歌 · C 切和弦 · D 深色 · F 全螢幕
        </p>
      </div>
    </div>
  );
}

function LeaderGuide() {
  return (
    <div className="space-y-2.5">
      <GuideCard
        icon={<Music2 size={20} />}
        title="新增詩歌"
        desc="詩歌庫上傳 PDF 或相片，自動轉 WebP 並 OCR 歌詞與和弦。支援多種語言。"
      />
      <GuideCard
        icon={<ListMusic size={20} />}
        title="排清單與 Flow"
        desc="敬拜清單設定每首歌的調性、BPM、段落 Flow 與過場指示，團員一目瞭然。"
      />
      <GuideCard
        icon={<Radio size={20} />}
        title="按「推送」通知全團換歌"
        desc="舞台或清單編輯畫面點「推送」，新歌即發送到所有裝置。樂手可選是否跟隨。"
      />
      <GuideCard
        icon={<WifiOff size={20} />}
        title="離線與裝置命名"
        desc="開啟清單自動快取樂譜，斷網也能瀏覽。設定頁為裝置命名，推送時顯示來源。"
      />
    </div>
  );
}

function GuideCard({
  icon,
  title,
  desc,
}: {
  icon: React.ReactNode;
  title: string;
  desc: string;
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5">
      <div className="mt-0.5 shrink-0 text-[var(--accent)]">{icon}</div>
      <div className="min-w-0">
        <p className="text-[13px] font-semibold text-[var(--fg)]">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-[var(--muted-fg)]">{desc}</p>
      </div>
    </div>
  );
}
