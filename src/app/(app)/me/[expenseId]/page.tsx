import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireSession } from '@/lib/auth/session';
import { getPersonalExpense } from '@/lib/data/personal-expenses';
import { formatJstDateTime, formatJstDateWithWeekday } from '@/lib/datetime';
import { CATEGORY_LABEL } from '@/lib/types';
import { idSchema } from '@/lib/validation/schemas';
import { AppHeader } from '@/components/nav/app-header';
import { Card, PageMain } from '@/components/ui/card';
import { Chip } from '@/components/ui/badge';
import { CategoryIcon } from '@/components/ui/category-icon';
import { LockIcon } from '@/components/ui/icons';
import { Yen } from '@/components/ui/yen';
import { PersonalExpenseActions } from '@/features/personal/personal-expense-actions';

export const metadata: Metadata = { title: '自分の記録' };
export const dynamic = 'force-dynamic';

export default async function PersonalExpenseDetailPage({
  params,
}: {
  params: Promise<{ expenseId: string }>;
}) {
  const session = await requireSession();
  const { expenseId } = await params;
  // URL から来る ID は Firestore のパスに使う前に形式を確かめる
  if (!idSchema.safeParse(expenseId).success) notFound();

  // 自分の userId のコレクションから読むので、他人の記録の ID を渡しても見つからない
  const expense = await getPersonalExpense({ userId: session.userId, expenseId });
  if (!expense) notFound();

  return (
    <>
      <AppHeader session={session} title="自分の記録" backHref="/me" size="narrow" />
      <PageMain size="narrow">
        <div className="flex flex-col gap-5">
          <Card className="flex flex-col items-center px-5 pb-6 pt-7 text-center">
            <CategoryIcon categoryId={expense.categoryId} size="lg" />
            <p className="mt-3 max-w-full truncate text-[15px] font-semibold text-ink-soft">
              {expense.memo || CATEGORY_LABEL[expense.categoryId]}
            </p>
            <Yen
              value={expense.amount}
              className="mt-1 text-[40px] font-extrabold leading-tight tracking-tight text-ink"
            />
            <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
              <Chip>{CATEGORY_LABEL[expense.categoryId]}</Chip>
              <Chip>
                <LockIcon size={12} strokeWidth={2.2} />
                自分だけ
              </Chip>
            </div>
          </Card>

          <Card as="div" className="px-4">
            <dl className="divide-y divide-line/70 text-[15px]">
              <Row label="日付">{formatJstDateWithWeekday(expense.date)}</Row>
              {expense.memo ? <Row label="メモ">{expense.memo}</Row> : null}
              <Row label="記録">
                <span className="text-sm text-ink-soft">{formatJstDateTime(expense.createdAt)}</span>
              </Row>
            </dl>
          </Card>

          <p className="flex items-start gap-2 px-1 text-sm leading-relaxed text-ink-faint">
            <LockIcon size={16} className="mt-0.5" />
            この記録はあなたにだけ見えます。ふたりの集計や精算には入りません。
          </p>

          <PersonalExpenseActions expenseId={expense.id} />
        </div>
      </PageMain>
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-[52px] items-center gap-4 py-2.5">
      <dt className="w-16 shrink-0 text-sm font-semibold text-ink-faint">{label}</dt>
      <dd className="min-w-0 flex-1 text-right text-ink">{children}</dd>
    </div>
  );
}
