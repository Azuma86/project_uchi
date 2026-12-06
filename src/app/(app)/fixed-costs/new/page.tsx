import type { Metadata } from 'next';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { todayJstDayKey } from '@/lib/datetime';
import { toMemberViews } from '@/lib/members';
import { AppHeader } from '@/components/nav/app-header';
import { FixedCostForm } from '@/features/fixed-costs/fixed-cost-form';

export const metadata: Metadata = { title: '固定費を追加' };
export const dynamic = 'force-dynamic';

export default async function NewFixedCostPage() {
  const session = await requireSession();
  const household = await getHousehold(session.familyId);
  return (
    <>
      <AppHeader session={session} title="固定費を追加" />
      <main className="mx-auto w-full max-w-xl px-4 py-4">
        <FixedCostForm
          familyId={session.familyId}
          members={toMemberViews(household.members, session.userId)}
          selfId={session.userId}
          defaultMonth={Number(todayJstDayKey().slice(5, 7))}
        />
      </main>
    </>
  );
}
