'use client';

import { useState } from 'react';
import { HelpCircle, Moon, Settings2, Sun } from 'lucide-react';
import Link from 'next/link';
import { BrandMark } from '@/components/BrandMark';
import { QuickGuideDialog } from '@/components/QuickGuideDialog';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useDarkMode } from '@/hooks/useDarkMode';
import { Button } from './ui';

export function TopBar() {
  const { signOut, user } = useAuth();
  const pathname = usePathname() ?? '/';
  const { dark, toggle } = useDarkMode();
  const [guideOpen, setGuideOpen] = useState(false);

  const nav = [
    { href: '/', label: '敬拜清單' },
    { href: '/songs/', label: '詩歌庫' },
  ];

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--bg)]/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-5xl items-center gap-1.5 px-2.5 sm:gap-2 sm:px-5">
        <Link href="/" className="flex min-h-[40px] shrink-0 items-center gap-2 font-semibold tracking-tight">
          <BrandMark size={32} />
          <span className="hidden whitespace-nowrap text-[15px] min-[430px]:inline sm:text-base">Sync Worship</span>
        </Link>

        <nav
          aria-label="主要導覽"
          className="ml-1 inline-flex items-center gap-0.5 rounded-xl border border-[var(--border)] bg-[var(--card)] p-0.5 sm:ml-4"
        >
          {nav.map((n) => {
            const active = n.href === '/' ? pathname === '/' : pathname.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                className={`flex min-h-[36px] items-center whitespace-nowrap rounded-lg px-2.5 text-sm transition-colors sm:px-3.5 ${
                  active
                    ? 'bg-[var(--soft)] font-semibold text-[var(--fg)]'
                    : 'text-[var(--muted-fg)] hover:text-[var(--fg)]'
                }`}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            onClick={toggle}
            aria-label={dark ? '切換淺色' : '切換深色'}
            className="!min-h-[40px] !px-2.5"
          >
            {dark ? <Sun size={17} /> : <Moon size={17} />}
          </Button>
          <Button
            variant="ghost"
            onClick={() => setGuideOpen(true)}
            aria-label="使用指南"
            title="使用指南"
            className="!min-h-[40px] !px-2.5"
          >
            <HelpCircle size={17} />
          </Button>
          <Link
            href="/settings/"
            aria-label="設定"
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-xl px-2 text-[var(--muted-fg)] transition-colors hover:bg-[var(--soft)] hover:text-[var(--fg)] sm:px-2.5"
          >
            <Settings2 size={17} />
          </Link>
          {user ? (
            <button
              onClick={() => void signOut()}
              className="flex min-h-[40px] items-center whitespace-nowrap rounded-lg px-2 text-xs text-[var(--muted-fg)] hover:text-[var(--fg)]"
            >
              登出
            </button>
          ) : null}
        </div>
      </div>
    </header>
      <QuickGuideDialog open={guideOpen} onClose={() => setGuideOpen(false)} />
    </>
  );
}
