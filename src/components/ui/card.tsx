import type { ReactNode } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/cn';
import { ChevronRightIcon } from '@/components/ui/icons';

/** 白いカード。薄い枠線とごく弱い影で背景から浮かせる */
export function Card({
  children,
  className,
  as = 'section',
}: {
  children: ReactNode;
  className?: string;
  as?: 'section' | 'div' | 'article';
}) {
  const Tag = as;
  return (
    <Tag className={cn('rounded-card border border-line/70 bg-surface shadow-card', className)}>
      {children}
    </Tag>
  );
}

/** カードの中の見出し (カードの中に操作があるフォームなどで使う) */
export function CardHeader({
  title,
  action,
  icon,
}: {
  title: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="flex min-h-[52px] items-center justify-between gap-3 px-4 pt-1">
      <h2 className="flex items-center gap-2 text-[15px] font-bold text-ink">
        {icon}
        {title}
      </h2>
      {action}
    </div>
  );
}

/**
 * カードの上に置くセクションの見出し。
 * 見出しをカードの外に出すと、カードの中が内容だけになって読みやすい (iOS の設定画面のような形)。
 */
export function SectionHeader({
  title,
  href,
  linkLabel,
  meta,
}: {
  title: ReactNode;
  /** 右側の「すべて見る ›」のリンク先 */
  href?: string;
  linkLabel?: string;
  /** 右側に出す補足 (件数・合計など)。リンクがあるときは出さない */
  meta?: ReactNode;
}) {
  return (
    <div className="flex min-h-[36px] items-end justify-between gap-3 px-1 pb-2">
      <h2 className="text-[15px] font-bold text-ink">{title}</h2>
      {href ? (
        <Link
          href={href}
          className="-my-2 -mr-2 flex min-h-[40px] items-center gap-0.5 rounded-lg px-2 text-sm font-semibold text-brand hover:bg-brand-soft/60"
        >
          {linkLabel ?? 'すべて見る'}
          <ChevronRightIcon size={16} />
        </Link>
      ) : meta ? (
        <span className="text-sm text-ink-faint">{meta}</span>
      ) : null}
    </div>
  );
}

export function CardLink({
  href,
  children,
  className,
}: {
  href: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        'block rounded-card border border-line/70 bg-surface shadow-card transition-colors hover:bg-surface-muted/60 active:bg-surface-muted',
        className,
      )}
    >
      {children}
    </Link>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
      {icon ? (
        <div
          className="mb-1 flex h-14 w-14 items-center justify-center rounded-2xl bg-surface-muted text-2xl text-ink-soft"
          aria-hidden
        >
          {icon}
        </div>
      ) : null}
      <p className="text-[15px] font-bold text-ink">{title}</p>
      {description ? (
        <p className="max-w-xs text-sm leading-relaxed text-balance text-ink-soft">{description}</p>
      ) : null}
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}

/** ページ本体。幅は一覧系 (wide) とフォーム系 (narrow) の 2 種類にそろえる */
export function PageMain({
  children,
  size = 'wide',
  flushBottom = false,
  className,
}: {
  children: ReactNode;
  size?: 'wide' | 'narrow';
  /** 下の余白をなくす (保存ボタンを画面の下に固定する入力画面で使う) */
  flushBottom?: boolean;
  className?: string;
}) {
  return (
    <main
      className={cn(
        'animate-in mx-auto w-full px-4 pt-4',
        !flushBottom && 'pb-8',
        size === 'narrow' ? 'max-w-xl' : 'max-w-3xl',
        className,
      )}
    >
      {children}
    </main>
  );
}
