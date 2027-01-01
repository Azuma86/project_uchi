import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { getTransaction } from '@/lib/data/transactions';
import { createReadUrl } from '@/lib/storage/gcs';
import { jstDayKey, todayJstDayKey } from '@/lib/datetime';
import { toMemberViews } from '@/lib/members';
import { canModifyTransaction } from '@/lib/permissions';
import { idSchema } from '@/lib/validation/schemas';
import { AppHeader } from '@/components/nav/app-header';
import { PageMain } from '@/components/ui/card';
import { QuickEntry } from '@/features/transactions/quick-entry';

export const metadata: Metadata = { title: '記録を編集' };
export const dynamic = 'force-dynamic';

export default async function EditTransactionPage({
  params,
}: {
  params: Promise<{ transactionId: string }>;
}) {
  const session = await requireSession();
  const { transactionId } = await params;
  // URL から来る ID は Firestore のパスに使う前に形式を確かめる
  if (!idSchema.safeParse(transactionId).success) notFound();

  // familyId のスコープで取得するので、他のペアの ID を渡しても見つからない
  const [transaction, household] = await Promise.all([
    getTransaction({ familyId: session.familyId, transactionId }),
    getHousehold(session.familyId),
  ]);
  if (!transaction) notFound();
  // 精算済みは編集できない (詳細画面に戻して理由を見せる)
  if (!canModifyTransaction(transaction)) redirect(`/transactions/${transaction.id}`);

  const receiptUrl = transaction.receiptStoragePath
    ? await createReadUrl({
        storagePath: transaction.receiptStoragePath,
        familyId: session.familyId,
      })
    : null;

  return (
    <>
      <AppHeader
        session={session}
        title="記録を編集"
        closeHref={`/transactions/${transaction.id}`}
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
            transactionId: transaction.id,
            amount: transaction.amount,
            categoryId: transaction.categoryId,
            paidBy: transaction.paidBy,
            date: jstDayKey(transaction.date),
            memo: transaction.memo,
            burdenMode: transaction.burdenMode,
            receiptStoragePath: transaction.receiptStoragePath,
            receiptUrl,
          }}
        />
      </PageMain>
    </>
  );
}
