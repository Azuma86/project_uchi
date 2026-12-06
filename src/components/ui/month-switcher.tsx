import Link from 'next/link';
import { ChevronLeftIcon, ChevronRightIcon } from '@/components/ui/icons';

/**
 * 月の切り替え (前の月 / 月の名前 / 次の月)。履歴とレポートで共通。
 * nextHref を渡さなければ「次の月」は出さない (先の月を見ても意味の無い画面のため)。
 */
export function MonthSwitcher({
  label,
  isCurrent,
  prevHref,
  nextHref,
}: {
  label: string;
  /** 今月なら「今月」の印を付ける */
  isCurrent: boolean;
  prevHref: string;
  nextHref?: string;
}) {
  return (
    <nav
      className="flex items-center justify-between rounded-2xl border border-line/70 bg-surface p-1 shadow-card"
      aria-label="月の切り替え"
    >
      <MonthLink href={prevHref} direction="prev" />
      <h2 className="text-[17px] font-bold text-ink">
        {label}
        {isCurrent ? <span className="ml-2 align-middle text-xs font-semibold text-brand">今月</span> : null}
      </h2>
      {nextHref ? <MonthLink href={nextHref} direction="next" /> : <span className="h-11 w-11" aria-hidden />}
    </nav>
  );
}

function MonthLink({ href, direction }: { href: string; direction: 'prev' | 'next' }) {
  return (
    <Link
      href={href}
      aria-label={direction === 'prev' ? '前の月' : '次の月'}
      className="pressable flex h-11 w-11 items-center justify-center rounded-xl text-ink-soft hover:bg-surface-muted"
    >
      {direction === 'prev' ? <ChevronLeftIcon size={22} /> : <ChevronRightIcon size={22} />}
    </Link>
  );
}
