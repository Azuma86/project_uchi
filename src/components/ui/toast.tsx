'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/cn';
import { Spinner } from '@/components/ui/button';
import { AlertIcon, CheckIcon } from '@/components/ui/icons';

const ACTION_CLASS =
  'flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl px-2 text-sm font-bold hover:bg-on-ink/10';

/** お知らせの中のリンク (「続けて記録」など) */
export function ToastLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={cn(ACTION_CLASS, 'text-brand-on-ink')}>
      {children}
    </Link>
  );
}

/** お知らせの中の送信ボタン (「取り消す」)。親の <form> を送る。先へ進むリンクと見分けられるよう本文と同じ色にする */
export function ToastButton({ pending, children }: { pending: boolean; children: ReactNode }) {
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending || undefined}
      className={cn(ACTION_CLASS, 'text-on-ink')}
    >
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
  // 押したボタンが消えると blur が届かないので、「どの文のときに操作していたか」で持つ
  const [heldMessage, setHeldMessage] = useState<string | null>(null);
  const held = heldMessage === message;

  useEffect(() => {
    const url = new URL(window.location.href);
    if (!queryKeys.some((key) => url.searchParams.has(key))) return;
    for (const key of queryKeys) url.searchParams.delete(key);
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }, [queryKeys]);

  // キーボードや読み上げで操作している間・ポインターを載せている間は消さない
  useEffect(() => {
    if (durationMs === null || held) return;
    const timer = window.setTimeout(() => setVisible(false), durationMs);
    return () => window.clearTimeout(timer);
  }, [durationMs, held, message]);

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
        onFocus={() => setHeldMessage(message)}
        onBlur={() => setHeldMessage(null)}
        onPointerEnter={(event) => event.pointerType === 'mouse' && setHeldMessage(message)}
        onPointerLeave={() => setHeldMessage(null)}
        className={cn(
          'animate-in flex min-h-[60px] w-full max-w-sm items-center gap-2 rounded-2xl bg-ink py-2 pl-3 pr-1 text-[15px] text-on-ink shadow-raised',
          visible && 'pointer-events-auto',
        )}
      >
        <span
          className={cn(
            'flex h-6 w-6 shrink-0 items-center justify-center rounded-full',
            tone === 'error' ? 'bg-danger-soft text-danger' : 'bg-accent-soft text-accent',
          )}
        >
          {tone === 'error' ? (
            <AlertIcon size={16} strokeWidth={2.4} />
          ) : (
            <CheckIcon size={16} strokeWidth={2.4} />
          )}
        </span>
        <span className="min-w-0 flex-1 font-semibold leading-snug">{message}</span>
        {children ? <div className="flex items-center gap-3">{children}</div> : null}
      </div>
    </div>
  );
}
