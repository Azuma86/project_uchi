import type { ComponentProps, ReactNode } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/cn';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'soft'
  | 'ghost'
  | 'danger'
  | 'danger-ghost'
  | 'danger-solid';
type Variant = ButtonVariant;
type Size = 'sm' | 'md' | 'lg' | 'cta';

const VARIANT: Record<Variant, string> = {
  primary:
    'bg-brand text-on-brand shadow-brand hover:bg-brand-dark active:bg-brand-dark disabled:bg-brand/45 disabled:shadow-none ' +
    'dark:disabled:bg-brand-soft dark:disabled:text-ink-faint dark:disabled:opacity-100',
  secondary:
    'bg-surface text-ink border border-line shadow-card hover:bg-surface-muted active:bg-surface-muted',
  soft: 'bg-brand-soft text-brand-dark hover:bg-brand-soft/70 active:bg-brand-soft/70',
  ghost: 'bg-transparent text-ink-soft hover:bg-ink/5 active:bg-ink/5',
  danger: 'bg-danger-soft text-danger hover:bg-danger/15 active:bg-danger/15',
  'danger-ghost': 'bg-transparent text-danger hover:bg-danger-soft active:bg-danger-soft',
  'danger-solid': 'bg-danger text-on-danger hover:bg-danger/90 active:bg-danger/90',
};

const SIZE: Record<Size, string> = {
  // 高さ 44px 以上 = 指でタップしやすい最小サイズ (sm は補助的な操作だけに使う)
  sm: 'min-h-[38px] px-3.5 text-sm rounded-xl',
  md: 'min-h-[46px] px-4 text-[15px] rounded-xl',
  lg: 'min-h-[54px] px-5 text-base rounded-2xl w-full',
  // 画面下に固定したバーの中の保存ボタン (幅は中身に合わせる)
  cta: 'min-h-[52px] px-6 text-base rounded-2xl',
};

const BASE =
  'pressable inline-flex items-center justify-center gap-2 font-semibold select-none ' +
  'disabled:cursor-not-allowed disabled:opacity-60';

/** 処理中を示す小さなくるくる。ボタンの文字の前に置く */
export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-block h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent',
        className,
      )}
    />
  );
}

export function Button({
  variant = 'primary',
  size = 'md',
  pending = false,
  className,
  children,
  disabled,
  ...props
}: ComponentProps<'button'> & {
  variant?: Variant;
  size?: Size;
  /** 送信中。くるくるを出して押せなくする */
  pending?: boolean;
}) {
  return (
    <button
      className={cn(BASE, VARIANT[variant], SIZE[size], className)}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      {...props}
    >
      {pending ? <Spinner /> : null}
      {children}
    </button>
  );
}

export function ButtonLink({
  href,
  variant = 'primary',
  size = 'md',
  className,
  children,
  prefetch,
}: {
  href: string;
  variant?: Variant;
  size?: Size;
  className?: string;
  children: ReactNode;
  prefetch?: boolean;
}) {
  return (
    <Link
      href={href}
      prefetch={prefetch}
      className={cn(BASE, VARIANT[variant], SIZE[size], className)}
    >
      {children}
    </Link>
  );
}

/** 丸いアイコンだけのリンク (ヘッダーの戻る・閉じるなど)。label は読み上げ用 */
export function IconLink({
  href,
  label,
  children,
  className,
}: {
  href: string;
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      className={cn(
        'pressable flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-ink/5 active:bg-ink/5',
        className,
      )}
    >
      {children}
    </Link>
  );
}
