import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { getRecurring } from '@/lib/data/recurring';
import { todayJstDayKey } from '@/lib/datetime';
import { toMemberViews } from '@/lib/members';
import { idSchema } from '@/lib/validation/schemas';
import { AppHeader } from '@/components/nav/app-header';
import { PageMain } from '@/components/ui/card';
import { FixedCostForm } from '@/features/fixed-costs/fixed-cost-form';

export const metadata: Metadata = { title: '固定費を編集' };
export const dynamic = 'force-dynamic';

export default async function EditFixedCostPage({
  params,
}: {
  params: Promise<{ recurringId: string }>;
}) {
  const session = await requireSession();
  const { recurringId } = await params;
  // URL から来る ID は Firestore のパスに使う前に形式を確かめる
  if (!idSchema.safeParse(recurringId).success) notFound();
  const [household, item] = await Promise.all([
    getHousehold(session.familyId),
    getRecurring({ familyId: session.familyId, recurringId }),
  ]);
  if (!item) notFound();

  return (
    <>
      <AppHeader session={session} title="固定費を編集" closeHref="/fixed-costs" size="narrow" />
      <PageMain size="narrow">
        <FixedCostForm
          familyId={session.familyId}
          members={toMemberViews(household.members, session.userId)}
          visibleCategoryIds={household.visibleCategoryIds}
          selfId={session.userId}
          defaultMonth={Number(todayJstDayKey().slice(5, 7))}
          item={item}
        />
      </PageMain>
    </>
  );
}
