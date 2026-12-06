import Link from 'next/link';
import type { Transaction } from '@/lib/types';
import { CATEGORY_EMOJI, CATEGORY_LABEL } from '@/lib/types';
import { formatYen } from '@/lib/format';
import { formatJstDateWithWeekday } from '@/lib/datetime';
import { findMember, type MemberView } from '@/lib/members';
import { SettleBadge } from '@/components/ui/badge';
import { MemberDot } from '@/components/ui/member-dot';

/**
 * 記録 1 件の行。
 * 左の色の点 = 払った人。立替がある記録には「立替」、精算済みなら「精算済み」と出す。
 */
export function TransactionRow({
  transaction,
  members,
  showDate = true,
}: {
  transaction: Transaction;
  members: MemberView[];
  showDate?: boolean;
}) {
  const payer = findMember(members, transaction.paidBy);
  const title = transaction.memo || CATEGORY_LABEL[transaction.categoryId];

  return (
    <Link
      href={`/transactions/${transaction.id}`}
      className="flex min-h-[64px] items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-muted active:bg-surface-muted"
    >
      <span className="relative shrink-0" aria-hidden>
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-muted text-lg">
          {CATEGORY_EMOJI[transaction.categoryId]}
        </span>
        <MemberDot
          color={payer.color}
          className="absolute -bottom-0.5 -right-0.5 ring-2 ring-surface"
        />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-[15px] font-medium text-ink">{title}</p>
          <SettleBadge status={transaction.settleStatus} />
        </div>
        <p className="truncate text-xs text-ink-faint">
          {showDate ? `${formatJstDateWithWeekday(transaction.date)} ・ ` : ''}
          {transaction.memo ? `${CATEGORY_LABEL[transaction.categoryId]} ・ ` : ''}
          {payer.label}が支払い
          {transaction.recurringId ? ' ・ 固定費' : ''}
          {transaction.receiptStoragePath ? ' ・ 🧾' : ''}
        </p>
      </div>

      <span className="tabular shrink-0 text-[15px] font-semibold text-ink">
        {formatYen(transaction.amount)}
      </span>
    </Link>
  );
}
