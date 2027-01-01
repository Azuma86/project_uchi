import type { Metadata } from 'next';
import Link from 'next/link';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { listRecurring } from '@/lib/data/recurring';
import { annualAmount, pendingMonths } from '@/lib/money/recurring';
import { todayJstDayKey } from '@/lib/datetime';
import { findMember, toMemberViews, type MemberView } from '@/lib/members';
import type { RecurringItem } from '@/lib/types';
import { AppHeader } from '@/components/nav/app-header';
import { Card, EmptyState, PageMain, SectionHeader } from '@/components/ui/card';
import { CategoryIcon } from '@/components/ui/category-icon';
import { InfoIcon, PlusIcon } from '@/components/ui/icons';
import { Yen } from '@/components/ui/yen';
import { cn } from '@/lib/cn';
import { ButtonLink } from '@/components/ui/button';
import { Chip } from '@/components/ui/badge';
import { MemberDot } from '@/components/ui/member-dot';

export const metadata: Metadata = { title: '固定費' };
export const dynamic = 'force-dynamic';

function scheduleLabel(item: RecurringItem): string {
  const day = item.dayOfMonth === 31 ? '月末' : `${item.dayOfMonth}日`;
  return item.frequency === 'yearly' ? `毎年${item.month}月${day}` : `毎月${day}`;
}

export default async function FixedCostsPage() {
  const session = await requireSession();
  const todayKey = todayJstDayKey();
  const [household, items] = await Promise.all([
    getHousehold(session.familyId),
    listRecurring(session.familyId),
  ]);
  const members = toMemberViews(household.members, session.userId);

  const active = items.filter((item) => item.active);
  const monthlyTotal = active
    .filter((item) => item.frequency === 'monthly' && item.amount !== null)
    .reduce((sum, item) => sum + (item.amount ?? 0), 0);
  const annualTotal = active.reduce((sum, item) => sum + (annualAmount(item) ?? 0), 0);
  const variableCount = active.filter((item) => item.amount === null).length;

  const stopped = items.filter((item) => !item.active);

  return (
    <>
      <AppHeader
        session={session}
        title="固定費"
        action={
          <ButtonLink href="/fixed-costs/new" size="sm" variant="soft">
            <PlusIcon size={16} strokeWidth={2.4} />
            追加
          </ButtonLink>
        }
      />
      <PageMain>
        <div className="flex flex-col gap-6">
          <Card className="grid grid-cols-2 divide-x divide-line/70">
            <div className="p-4">
              <p className="text-xs font-bold text-ink-soft">毎月の固定費</p>
              <Yen value={monthlyTotal} className="mt-1 block text-2xl font-extrabold text-ink" />
              {variableCount > 0 ? (
                <p className="mt-0.5 text-xs text-ink-faint">＋ 金額が変わるもの {variableCount}件</p>
              ) : null}
            </div>
            <div className="p-4">
              <p className="text-xs font-bold text-ink-soft">1年あたり</p>
              <Yen value={annualTotal} className="mt-1 block text-2xl font-extrabold text-ink" />
              <p className="mt-0.5 text-xs text-ink-faint">サブスクの見直しの目安に</p>
            </div>
          </Card>

          <section>
            <SectionHeader title="登録している固定費" meta={active.length > 0 ? `${active.length}件` : undefined} />
            <Card className="overflow-hidden">
              {active.length === 0 ? (
                <EmptyState
                  icon="🏠"
                  title="固定費はまだありません"
                  description="家賃・光熱費・通信・サブスクなどを登録すると、引き落とし日に自動で記録されます"
                  action={
                    <ButtonLink href="/fixed-costs/new" size="md">
                      固定費を追加する
                    </ButtonLink>
                  }
                />
              ) : (
                <FixedCostList items={active} members={members} todayKey={todayKey} />
              )}
            </Card>
          </section>

          {stopped.length > 0 ? (
            <section>
              <SectionHeader title="停止中" meta={`${stopped.length}件`} />
              <Card className="overflow-hidden">
                <FixedCostList items={stopped} members={members} todayKey={todayKey} />
              </Card>
            </section>
          ) : null}

          <p className="flex items-start gap-2 px-1 text-xs leading-relaxed text-ink-faint">
            <InfoIcon size={16} className="mt-px" />
            <span>
              金額の決まっている固定費は、引き落とし日を過ぎるとホームを開いたときに自動で記録されます。
              誰の負担になるかは、カテゴリの担当に従います。
            </span>
          </p>
        </div>
      </PageMain>
    </>
  );
}

function FixedCostList({
  items,
  members,
  todayKey,
}: {
  items: RecurringItem[];
  members: MemberView[];
  todayKey: string;
}) {
  return (
    <ul className="divide-y divide-line/70">
      {items.map((item) => {
        const payer = findMember(members, item.paidBy);
        const needsInput = item.amount === null && pendingMonths(item, todayKey).length > 0;
        return (
          <li key={item.id}>
            <Link
              href={`/fixed-costs/${item.id}/edit`}
              className={cn(
                'flex min-h-[68px] items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-muted/60',
                !item.active && 'opacity-70',
              )}
            >
              <CategoryIcon categoryId={item.categoryId} />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-[15px] font-semibold text-ink">
                  <span className="truncate">{item.name}</span>
                  {needsInput ? <Chip tone="warn">入力待ち</Chip> : null}
                </p>
                <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-ink-faint">
                  {scheduleLabel(item)} ・
                  <MemberDot size="sm" color={payer.color} />
                  {payer.label}
                </p>
              </div>
              {item.amount !== null ? (
                <Yen value={item.amount} className="shrink-0 text-base font-bold text-ink" />
              ) : (
                <span className="shrink-0 text-sm font-semibold text-ink-faint">毎回入力</span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
