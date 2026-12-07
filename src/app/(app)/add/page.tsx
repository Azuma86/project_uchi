import type { Metadata } from 'next';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { getRecurring } from '@/lib/data/recurring';
import { todayJstDayKey } from '@/lib/datetime';
import { toMemberViews } from '@/lib/members';
import { dueDayKey } from '@/lib/money/recurring';
import { idSchema } from '@/lib/validation/schemas';
import { AppHeader } from '@/components/nav/app-header';
import { PageMain } from '@/components/ui/card';
import { QuickEntry, type QuickEntryInitial } from '@/features/transactions/quick-entry';

export const metadata: Metadata = { title: '記録する' };
export const dynamic = 'force-dynamic';

/**
 * 支出の記録画面。
 * ?recurring={固定費ID} で開くと、その固定費の内容 (カテゴリ・支払う人・名前) を入れた状態で始まる
 * (ホームの「金額の入力をお願いします」から来たとき)。
 * ?scope=me で開くと「自分だけ」を選んだ状態で始まる (自分の記録の画面から来たとき)。
 */
export default async function AddPage({
  searchParams,
}: {
  searchParams: Promise<{ recurring?: string; scope?: string }>;
}) {
  const session = await requireSession();
  const params = await searchParams;
  const todayKey = todayJstDayKey();

  const recurringId = idSchema.safeParse(params.recurring ?? '').success ? params.recurring! : null;
  const [household, recurring] = await Promise.all([
    getHousehold(session.familyId),
    recurringId ? getRecurring({ familyId: session.familyId, recurringId }) : Promise.resolve(null),
  ]);

  const members = toMemberViews(household.members, session.userId);
  const recurringPayer =
    recurring && household.memberIds.includes(recurring.paidBy) ? recurring.paidBy : session.userId;

  const initial: QuickEntryInitial = recurring
    ? {
        amount: recurring.amount,
        categoryId: recurring.categoryId,
        paidBy: recurringPayer,
        // 引き落とし日が今月にあればその日、なければ今日
        date: dueDayKey(recurring, todayKey.slice(0, 7)) ?? todayKey,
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
        title={recurring ? `${recurring.name}を記録` : '支出を記録'}
        closeHref="/home"
        size="narrow"
      />
      <PageMain size="narrow" flushBottom>
        <QuickEntry
          familyId={session.familyId}
          members={members}
          rules={household.rules}
          visibleCategoryIds={household.visibleCategoryIds}
          todayKey={todayKey}
          initial={initial}
          recurringId={recurring?.id ?? null}
          initialScope={params.scope === 'me' ? 'me' : 'pair'}
        />
      </PageMain>
    </>
  );
}
