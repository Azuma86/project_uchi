import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { getRecurring } from '@/lib/data/recurring';
import { shortMonthLabel, todayJstDayKey } from '@/lib/datetime';
import { toMemberViews } from '@/lib/members';
import { dueDayKey, pendingMonths } from '@/lib/money/recurring';
import { idSchema } from '@/lib/validation/schemas';
import { AppHeader } from '@/components/nav/app-header';
import { PageMain } from '@/components/ui/card';
import { QuickEntry, type QuickEntryInitial } from '@/features/transactions/quick-entry';

export const metadata: Metadata = { title: '記録する' };
export const dynamic = 'force-dynamic';

/**
 * 支出の記録画面。
 * ?recurring={固定費ID}&month={年月} で開くと、その固定費の内容 (カテゴリ・支払う人・名前) を
 * 入れた状態で始まる (ホームの「金額の入力をお願いします」から来たとき)。
 * ?scope=me で開くと「自分だけ」を選んだ状態で始まる (自分の記録の画面から来たとき)。
 * ?retry={ID} で開くと、受け付けられずに端末に残っている記録の内容を入れた状態で始まる。
 */
export default async function AddPage({
  searchParams,
}: {
  searchParams: Promise<{ recurring?: string; month?: string; scope?: string; retry?: string }>;
}) {
  const session = await requireSession();
  const params = await searchParams;
  const todayKey = todayJstDayKey();

  const recurringId = idSchema.safeParse(params.recurring ?? '').success ? params.recurring! : null;
  const [household, recurring] = await Promise.all([
    getHousehold(session.familyId),
    recurringId ? getRecurring({ familyId: session.familyId, recurringId }) : Promise.resolve(null),
  ]);

  // 記録するのは、未記録のいちばん古い月。ホームを開いたあとに相手が入力していて
  // その月がもう無ければ、違う月の分として入力させないようにホームへ戻す
  const recurringMonth = recurring ? pendingMonths(recurring, todayKey)[0] : undefined;
  if (recurring && (!recurringMonth || (params.month && params.month !== recurringMonth))) {
    redirect('/home?done=recurring-already');
  }

  const members = toMemberViews(household.members, session.userId);
  const recurringPayer =
    recurring && household.memberIds.includes(recurring.paidBy) ? recurring.paidBy : session.userId;

  const initial: QuickEntryInitial = recurring && recurringMonth
    ? {
        amount: recurring.amount,
        categoryId: recurring.categoryId,
        paidBy: recurringPayer,
        date: dueDayKey(recurring, recurringMonth) ?? todayKey,
        memo: recurring.name,
        burdenMode: 'rule',
        receiptStoragePath: null,
        receiptUrl: null,
      }
    : {
        amount: null,
        categoryId: null,
        paidBy: session.userId,
        date: todayKey,
        memo: '',
        burdenMode: 'rule',
        receiptStoragePath: null,
        receiptUrl: null,
      };

  return (
    <>
      <AppHeader
        session={session}
        title={
          recurring && recurringMonth
            ? `${recurring.name}（${shortMonthLabel(recurringMonth)}分）`
            : '支出を記録'
        }
        closeHref="/home"
        size="narrow"
      />
      <PageMain size="narrow" flushBottom>
        <QuickEntry
          familyId={session.familyId}
          userId={session.userId}
          members={members}
          rules={household.rules}
          visibleCategoryIds={household.visibleCategoryIds}
          todayKey={todayKey}
          initial={initial}
          recurring={recurring && recurringMonth ? { id: recurring.id, month: recurringMonth } : null}
          initialScope={params.scope === 'me' ? 'me' : 'pair'}
          retryId={params.retry ?? null}
        />
      </PageMain>
    </>
  );
}
