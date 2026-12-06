import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import type { SettleStatus } from '@/lib/types';

/** 立替の状態を示す小さなラベル。立替の無い記録には何も出さない。 */
export function SettleBadge({ status }: { status: SettleStatus }) {
  if (status === 'none') return null;
  return <Chip tone={status === 'open' ? 'warn' : 'neutral'}>{status === 'open' ? '立替' : '精算済み'}</Chip>;
}

export function Chip({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: 'neutral' | 'brand' | 'accent' | 'warn';
}) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] leading-4 font-bold',
        tone === 'brand' && 'bg-brand-soft text-brand-dark',
        tone === 'accent' && 'bg-accent-soft text-accent',
        tone === 'warn' && 'bg-warn-soft text-warn',
        tone === 'neutral' && 'bg-surface-muted text-ink-soft',
      )}
    >
      {children}
    </span>
  );
}
