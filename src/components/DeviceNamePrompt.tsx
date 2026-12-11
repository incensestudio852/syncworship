'use client';

import { useEffect, useRef, useState } from 'react';
import { Smartphone } from 'lucide-react';
import { CFG } from '@/config';
import { Button, Input } from './ui';

type Props = {
  open: boolean;
  initialName?: string;
  title?: string;
  showWelcome?: boolean;
  onSave: (name: string) => void;
  onSkip?: () => void;
  children?: React.ReactNode;
};

/**
 * First-run device naming. Replaces window.prompt(), which blocks the main
 * thread entirely on mobile Safari and refuses to render inside a PWA.
 */
export function DeviceNamePrompt({
  open,
  initialName = '',
  title,
  showWelcome = true,
  onSave,
  onSkip,
  children,
}: Props) {
  const [name, setName] = useState(initialName);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(initialName);
    const t = window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => window.clearTimeout(t);
  }, [open, initialName]);

  if (!open) return null;

  const submit = () => {
    const v = name.trim().slice(0, 24);
    if (!v) return;
    onSave(v);
  };

  return (
    <div
      className="fixed inset-0 z-[180] grid place-items-center bg-black/55 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="為這部裝置命名"
    >
      <div className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-2xl">
        <div className="mb-3 flex items-center gap-2 text-base font-semibold">
          <Smartphone size={17} className="text-[var(--accent)]" />
          {title ?? '為這部裝置命名'}
        </div>
        {children}
        {showWelcome ? (
          <div className="mb-4 rounded-xl bg-[var(--soft)]/70 p-3 text-xs">
            <p className="font-semibold text-[var(--fg)]">歡迎使用 Sync Worship</p>
            <ol className="mt-1.5 space-y-1 text-xs leading-relaxed text-[var(--muted-fg)]">
              <li>1. 詩歌庫上傳樂譜、歌詞</li>
              <li>2. 敬拜清單排歌、設流程</li>
              <li>3. 舞台模式一按推送，全隊同步</li>
            </ol>
          </div>
        ) : null}
        {children && title ? (
          <p className="mb-1 text-xs font-medium text-[var(--fg)]">為這部裝置命名</p>
        ) : null}
        <p className="mb-3 text-xs leading-relaxed text-[var(--muted-fg)]">
          名稱會顯示在舞台「由 ___ 推送」，讓大家認出是哪台裝置。
        </p>
        <Input
          ref={inputRef}
          value={name}
          maxLength={24}
          onChange={(e) => setName(e.target.value)}
          placeholder="例如：台上 iPad"
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
          }}
        />
        <div className="mt-4 flex justify-end gap-2">
          {onSkip ? (
            <Button variant="ghost" onClick={onSkip}>
              稍後再說
            </Button>
          ) : null}
          <Button variant="primary" onClick={submit} disabled={!name.trim()}>
            {showWelcome ? '開始使用' : '儲存'}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Read the stored device name without ever prompting. */
export function storedDeviceName(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const v = window.localStorage.getItem(CFG.DEVICE_NAME_KEY);
    return v && v.trim() ? v.trim() : null;
  } catch {
    return null;
  }
}

/** Guess a sensible default label from the UA. */
export function guessDeviceName(): string {
  if (typeof navigator === 'undefined') return '裝置';
  const ua = navigator.userAgent;
  if (/iPad|Macintosh.*Mobile|Tablet/i.test(ua)) return 'iPad';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/Android/i.test(ua)) return 'Android';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows';
  return '裝置';
}
