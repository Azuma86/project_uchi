'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/cn';
import { Spinner } from '@/components/ui/button';
import { AlertIcon, CheckIcon } from '@/components/ui/icons';

const ACTION_CLASS =
  'flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-sm font-bold text-brand-on-dark hover:bg-white/10';

/** お知らせの中のリンク (「続けて記録」など) */
export function ToastLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={ACTION_CLASS}>
      {children}
    </Link>
  );
}

/** お知らせの中の送信ボタン (「取り消す」)。親の <form> を送る */
export function ToastButton({ pending, children }: { pending: boolean; children: ReactNode }) {
  return (
    <button type="submit" disabled={pending} aria-busy={pending || undefined} className={ACTION_CLASS}>
      {pending ? <Spinner /> : null}
      {children}
    </button>
  );
}

/**
 * 保存したあとに画面下に数秒だけ出すお知らせ。
 *
 * 表示のきっかけは URL のクエリ (?done=saved など。flash-toast.tsx)。表示したらクエリを URL から消して、
 * 再読み込みや「戻る」でもう一度出ないようにする
 * (history.replaceState は Next.js のルーターと連動するので、ページは読み直されない)。
 */
export function Toast({
  message,
  queryKeys,
  tone = 'success',
  durationMs,
  children,
}: {
  message: string;
  /** URL から消すクエリの名前 */
  queryKeys: readonly string[];
  tone?: 'success' | 'error';
  /** 出しておく時間。null なら消さない (処理の結果を待っている間) */
  durationMs: number | null;
  /** 右側に置く操作 (ToastLink / ToastButton) */
  children?: ReactNode;
}) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (!queryKeys.some((key) => url.searchParams.has(key))) return;
    for (const key of queryKeys) url.searchParams.delete(key);
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }, [queryKeys]);

  useEffect(() => {
    if (durationMs === null) return;
    const timer = window.setTimeout(() => setVisible(false), durationMs);
    return () => window.clearTimeout(timer);
  }, [durationMs]);

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'pointer-events-none fixed inset-x-0 z-40 flex justify-center px-4 transition-all duration-300 motion-reduce:transition-none',
        'bottom-[calc(88px+env(safe-area-inset-bottom))] md:bottom-8',
        visible ? 'translate-y-0 opacity-100' : 'invisible translate-y-3 opacity-0',
      )}
    >
      {/* 消えるときもふわっと消えるよう、要素は残して透明にする */}
      <div
        aria-hidden={!visible}
        className={cn(
          'animate-in flex min-h-[60px] w-full max-w-sm items-center gap-1 rounded-2xl bg-ink py-2 pl-4 pr-2 text-[15px] text-white shadow-raised',
          visible && 'pointer-events-auto',
        )}
      >
        <span
          className={cn(
            'mr-2 flex h-6 w-6 shrink-0 items-center justify-center rounded-full',
            tone === 'error' ? 'bg-danger-soft text-danger' : 'bg-accent-soft text-accent',
          )}
        >
          {tone === 'error' ? (
            <AlertIcon size={16} strokeWidth={2.4} />
          ) : (
            <CheckIcon size={16} strokeWidth={2.4} />
          )}
        </span>
        <span className="min-w-0 flex-1 pr-1 font-semibold leading-snug">{message}</span>
        {children}
      </div>
    </div>
  );
}
