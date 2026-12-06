import type { Metadata } from 'next';
import Link from 'next/link';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { listRecurring } from '@/lib/data/recurring';
import { annualAmount, isDueToday } from '@/lib/money/recurring';
import { todayJstDayKey } from '@/lib/datetime';
import { formatYen } from '@/lib/format';
import { findMember, toMemberViews } from '@/lib/members';
import { CATEGORY_EMOJI, type RecurringItem } from '@/lib/types';
import { AppHeader } from '@/components/nav/app-header';
import { Card, CardHeader, EmptyState } from '@/components/ui/card';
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

  return (
    <>
      <AppHeader session={session} title="固定費" />
      <main className="mx-auto w-full max-w-3xl px-4 py-4">
        <div className="flex flex-col gap-4 pb-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl border border-line bg-surface p-4">
              <p className="text-xs text-ink-faint">毎月の固定費</p>
              <p className="tabular mt-1 text-xl font-bold text-ink">{formatYen(monthlyTotal)}</p>
              {variableCount > 0 ? (
                <p className="mt-0.5 text-xs text-ink-faint">＋ 金額が変わるもの {variableCount}件</p>
              ) : null}
            </div>
            <div className="rounded-2xl border border-line bg-surface p-4">
              <p className="text-xs text-ink-faint">1年あたり</p>
              <p className="tabular mt-1 text-xl font-bold text-ink">{formatYen(annualTotal)}</p>
              <p className="mt-0.5 text-xs text-ink-faint">サブスクの見直しの目安に</p>
            </div>
          </div>

          <Card>
            <CardHeader
              title="登録している固定費"
              action={
                <ButtonLink href="/fixed-costs/new" size="sm">
                  ＋ 追加
                </ButtonLink>
              }
            />
            {items.length === 0 ? (
              <EmptyState
                icon="🏠"
                title="固定費はまだありません"
                description="家賃・光熱費・通信・サブスクなどを登録すると、引き落とし日に自動で記録されます"
              />
            ) : (
              <ul className="divide-y divide-line">
                {items.map((item) => {
                  const payer = findMember(members, item.paidBy);
                  const needsInput = item.amount === null && isDueToday(item, todayKey);
                  return (
                    <li key={item.id}>
                      <Link
                        href={`/fixed-costs/${item.id}/edit`}
                        className="flex min-h-[64px] items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-muted"
                      >
                        <span
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-muted text-lg"
                          aria-hidden
                        >
                          {CATEGORY_EMOJI[item.categoryId]}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="flex items-center gap-2 truncate text-[15px] font-medium text-ink">
                            {item.name}
                            {!item.active ? <Chip>停止中</Chip> : null}
                            {needsInput ? <Chip tone="warn">入力待ち</Chip> : null}
                          </p>
                          <p className="flex items-center gap-1 truncate text-xs text-ink-faint">
                            {scheduleLabel(item)} ・
                            <MemberDot size="sm" color={payer.color} />
                            {payer.label}
                          </p>
                        </div>
                        <span className="tabular shrink-0 text-[15px] font-semibold text-ink">
                          {item.amount !== null ? formatYen(item.amount) : '毎回入力'}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <p className="px-1 text-xs leading-relaxed text-ink-faint">
            金額の決まっている固定費は、引き落とし日を過ぎるとホームを開いたときに自動で記録されます。
            誰の負担になるかは、カテゴリの担当に従います。
          </p>
        </div>
      </main>
    </>
  );
}
