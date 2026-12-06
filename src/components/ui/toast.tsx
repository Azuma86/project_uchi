'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/cn';
import { CheckIcon } from '@/components/ui/icons';

/**
 * 保存したあとに画面下に数秒だけ出すお知らせ。
 *
 * 表示のきっかけは URL のクエリ (?done=saved など。flash-toast.tsx)。表示したらクエリを URL から消して、
 * 再読み込みや「戻る」でもう一度出ないようにする
 * (history.replaceState は Next.js のルーターと連動するので、ページは読み直されない)。
 */
export function Toast({
  message,
  queryKey,
  actionHref,
  actionLabel,
}: {
  message: string;
  /** URL から消すクエリの名前 */
  queryKey: string;
  actionHref?: string;
  actionLabel?: string;
}) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has(queryKey)) {
      url.searchParams.delete(queryKey);
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    }
    const timer = window.setTimeout(() => setVisible(false), 4500);
    return () => window.clearTimeout(timer);
  }, [queryKey]);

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
          'animate-in flex w-full max-w-sm items-center gap-3 rounded-2xl bg-ink py-2 pl-4 pr-2 text-[15px] text-white shadow-raised',
          visible && 'pointer-events-auto',
        )}
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent-soft text-accent">
          <CheckIcon size={16} strokeWidth={2.4} />
        </span>
        <span className="flex-1 font-semibold">{message}</span>
        {actionHref && actionLabel ? (
          <Link
            href={actionHref}
            className="flex min-h-[40px] items-center rounded-xl px-3 text-sm font-bold text-brand-on-dark hover:bg-white/10"
          >
            {actionLabel}
          </Link>
        ) : (
          <span className="h-10" />
        )}
      </div>
    </div>
  );
}
