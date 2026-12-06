import Link from 'next/link';
import { CATEGORY_LABEL } from '@/lib/types';
import { formatYen } from '@/lib/format';
import type { MyEntry } from '@/lib/money/my-month';
import { Chip } from '@/components/ui/badge';
import { CategoryIcon } from '@/components/ui/category-icon';
import { UsersIcon } from '@/components/ui/icons';
import { Yen } from '@/components/ui/yen';

/**
 * 「自分の記録」の 1 行。
 * - 自分だけの記録: 使った額。押すと自分の記録の詳細へ
 * - ふたりの記録: 自分の負担額。「ふたり」の印と支出額を添え、押すとふたりの記録の詳細へ
 */
export function MyExpenseRow({ entry }: { entry: MyEntry }) {
  const title = entry.memo || CATEGORY_LABEL[entry.categoryId];
  const details = [
    entry.kind === 'shared' ? `${formatYen(entry.totalAmount)} のうち自分の負担` : null,
    entry.memo ? CATEGORY_LABEL[entry.categoryId] : null,
  ].filter(Boolean);
  const href = entry.kind === 'shared' ? `/transactions/${entry.id}` : `/me/${entry.id}`;

  return (
    <Link
      href={href}
      className="flex min-h-[68px] items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-muted/60 active:bg-surface-muted"
    >
      <CategoryIcon categoryId={entry.categoryId} />

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p className="truncate text-[15px] font-semibold text-ink">{title}</p>
          {entry.kind === 'shared' ? (
            <Chip>
              <UsersIcon size={12} strokeWidth={2.2} />
              ふたり
            </Chip>
          ) : null}
        </div>
        {details.length > 0 ? (
          <p className="mt-0.5 truncate text-xs text-ink-faint">{details.join(' ・ ')}</p>
        ) : null}
      </div>

      <Yen value={entry.amount} className="shrink-0 text-base font-bold text-ink" />
    </Link>
  );
}
