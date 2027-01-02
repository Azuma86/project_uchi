import Link from 'next/link';
import type { Transaction } from '@/lib/types';
import { CATEGORY_LABEL } from '@/lib/types';
import { formatJstDateWithWeekday } from '@/lib/datetime';
import { findMember, type MemberView } from '@/lib/members';
import { SettleBadge } from '@/components/ui/badge';
import { CategoryIcon } from '@/components/ui/category-icon';
import { CommentIcon, ReceiptIcon, RepeatIcon } from '@/components/ui/icons';
import { Yen } from '@/components/ui/yen';

/**
 * 記録 1 件の行。
 * アイコン右下の色の点と説明の先頭 = 払った人。立替がある記録には「立替」、精算済みなら「精算済み」と出す。
 */
export function TransactionRow({
  transaction,
  members,
  showDate = true,
  href = `/transactions/${transaction.id}`,
}: {
  transaction: Transaction;
  members: MemberView[];
  showDate?: boolean;
  /** 開く画面。戻り先を変えたいときに渡す */
  href?: string;
}) {
  const payer = findMember(members, transaction.paidBy);
  const title = transaction.memo || CATEGORY_LABEL[transaction.categoryId];
  // 誰が払ったかは色の点だけに頼らず文字でも出す。狭い画面で切れないよう先頭に置く
  const details = [
    `${payer.label}が払った`,
    showDate ? formatJstDateWithWeekday(transaction.date) : null,
    transaction.memo ? CATEGORY_LABEL[transaction.categoryId] : null,
  ].filter(Boolean);

  return (
    <Link
      href={href}
      className="flex min-h-[68px] items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-muted/60 active:bg-surface-muted"
    >
      <CategoryIcon categoryId={transaction.categoryId} dotColor={payer.color} />

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p className="truncate text-[15px] font-semibold text-ink">{title}</p>
          <SettleBadge status={transaction.settleStatus} />
        </div>
        <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-ink-faint">
          <span className="truncate">{details.join(' ・ ')}</span>
          {transaction.recurringId ? (
            <RepeatIcon size={13} aria-label="固定費" role="img" aria-hidden={false} />
          ) : null}
          {transaction.receiptStoragePath ? (
            <ReceiptIcon size={13} aria-label="レシートあり" role="img" aria-hidden={false} />
          ) : null}
          {transaction.comments.length > 0 ? (
            <span className="flex shrink-0 items-center gap-0.5 font-semibold text-ink-soft">
              <CommentIcon size={13} aria-label="ひとこと" role="img" aria-hidden={false} />
              <span className="tabular">{transaction.comments.length}</span>
            </span>
          ) : null}
        </p>
      </div>

      <Yen value={transaction.amount} className="shrink-0 text-base font-bold text-ink" />
    </Link>
  );
}
