import { CATEGORY_LABEL, type CategoryId } from '@/lib/types';
import { Card, SectionHeader } from '@/components/ui/card';
import { CategoryIcon } from '@/components/ui/category-icon';
import { Yen } from '@/components/ui/yen';

/** 月のカテゴリ別の合計 (多い順に渡す)。割合と細いバーで大きさを見せる */
export function CategoryBreakdown({
  rows,
  total,
}: {
  rows: readonly { categoryId: CategoryId; total: number }[];
  total: number;
}) {
  if (rows.length === 0) return null;
  return (
    <section>
      <SectionHeader title="カテゴリ別" />
      <Card>
        <ul className="flex flex-col gap-3.5 p-4">
          {rows.map((row) => {
            const ratio = total > 0 ? row.total / total : 0;
            return (
              <li key={row.categoryId} className="flex items-center gap-3">
                <CategoryIcon categoryId={row.categoryId} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-sm font-semibold text-ink">
                      {CATEGORY_LABEL[row.categoryId]}
                    </span>
                    <span className="flex items-baseline gap-2">
                      <span className="tabular text-xs text-ink-faint">{Math.round(ratio * 100)}%</span>
                      <Yen value={row.total} className="text-sm font-bold text-ink" />
                    </span>
                  </div>
                  <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-surface-muted">
                    <span
                      className="block h-full rounded-full bg-ink-soft/45"
                      style={{ width: `${Math.max(3, Math.round(ratio * 100))}%` }}
                    />
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
    </section>
  );
}
