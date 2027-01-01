import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { getPersonalExpense } from '@/lib/data/personal-expenses';
import { jstDayKey, todayJstDayKey } from '@/lib/datetime';
import { toMemberViews } from '@/lib/members';
import { idSchema } from '@/lib/validation/schemas';
import { AppHeader } from '@/components/nav/app-header';
import { PageMain } from '@/components/ui/card';
import { QuickEntry } from '@/features/transactions/quick-entry';

export const metadata: Metadata = { title: '自分の記録を編集' };
export const dynamic = 'force-dynamic';

export default async function EditPersonalExpensePage({
  params,
}: {
  params: Promise<{ expenseId: string }>;
}) {
  const session = await requireSession();
  const { expenseId } = await params;
  if (!idSchema.safeParse(expenseId).success) notFound();

  // 自分の userId のコレクションから読むので、他人の記録の ID を渡しても見つからない
  const [expense, household] = await Promise.all([
    getPersonalExpense({ userId: session.userId, expenseId }),
    getHousehold(session.familyId),
  ]);
  if (!expense) notFound();

  return (
    <>
      <AppHeader
        session={session}
        title="自分の記録を編集"
        closeHref={`/me/${expense.id}`}
        size="narrow"
      />
      <PageMain size="narrow" flushBottom>
        <QuickEntry
          familyId={session.familyId}
          userId={session.userId}
          members={toMemberViews(household.members, session.userId)}
          rules={household.rules}
          visibleCategoryIds={household.visibleCategoryIds}
          todayKey={todayJstDayKey()}
          initial={{
            personalExpenseId: expense.id,
            amount: expense.amount,
            categoryId: expense.categoryId,
            paidBy: session.userId,
            date: jstDayKey(expense.date),
            memo: expense.memo,
            burdenMode: 'rule',
            receiptStoragePath: null,
            receiptUrl: null,
          }}
        />
      </PageMain>
    </>
  );
}
