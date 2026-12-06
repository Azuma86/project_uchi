import type { Metadata } from 'next';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { todayJstDayKey } from '@/lib/datetime';
import { toMemberViews } from '@/lib/members';
import { AppHeader } from '@/components/nav/app-header';
import { PageMain } from '@/components/ui/card';
import { FixedCostForm } from '@/features/fixed-costs/fixed-cost-form';

export const metadata: Metadata = { title: '固定費を追加' };
export const dynamic = 'force-dynamic';

export default async function NewFixedCostPage() {
  const session = await requireSession();
  const household = await getHousehold(session.familyId);
  return (
    <>
      <AppHeader session={session} title="固定費を追加" closeHref="/fixed-costs" size="narrow" />
      <PageMain size="narrow">
        <FixedCostForm
          familyId={session.familyId}
          members={toMemberViews(household.members, session.userId)}
          visibleCategoryIds={household.visibleCategoryIds}
          selfId={session.userId}
          defaultMonth={Number(todayJstDayKey().slice(5, 7))}
        />
      </PageMain>
    </>
  );
}
