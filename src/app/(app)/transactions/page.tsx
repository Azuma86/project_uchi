import type { Metadata } from 'next';
import Link from 'next/link';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { listRecurring, postDueRecurring } from '@/lib/data/recurring';
import { listMonthSettlements } from '@/lib/data/settlements';
import { listMonthTransactions } from '@/lib/data/transactions';
import { summarizeMonth } from '@/lib/money/balance';
import {
  currentJstMonthKey,
  formatJstDateWithWeekday,
  formatJstMonth,
  groupByJstDay,
  isValidMonthKey,
  shiftMonthKey,
  todayJstDayKey,
} from '@/lib/datetime';
import { toMemberViews } from '@/lib/members';
import { AppHeader } from '@/components/nav/app-header';
import { Card, EmptyState, PageMain } from '@/components/ui/card';
import { ChartIcon, ReceiptIcon } from '@/components/ui/icons';
import { MonthSwitcher } from '@/components/ui/month-switcher';
import { Yen } from '@/components/ui/yen';
import { ButtonLink } from '@/components/ui/button';
import { BurdenBar } from '@/features/money/burden-bar';
import { CategoryBreakdown } from '@/features/money/category-breakdown';
import { CalendarView } from '@/features/transactions/calendar-view';
import { TransactionRow } from '@/features/transactions/transaction-row';
import { cn } from '@/lib/cn';

export const metadata: Metadata = { title: '履歴' };
export const dynamic = 'force-dynamic';

const FILTERS = [
  { value: null, label: 'すべて' },
  { value: 'advance', label: '立替あり' },
  { value: 'open', label: '未精算' },
] as const;
type Filter = (typeof FILTERS)[number]['value'];

const VIEWS = [
  { value: 'list', label: '一覧' },
  { value: 'calendar', label: 'カレンダー' },
] as const;
type View = (typeof VIEWS)[number]['value'];

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; filter?: string; view?: string }>;
}) {
  const session = await requireSession();
  const params = await searchParams;
  const todayKey = todayJstDayKey();
  const currentMonth = currentJstMonthKey();

  const monthKey = params.month && isValidMonthKey(params.month) ? params.month : currentMonth;
  const filter: Filter = params.filter === 'advance' || params.filter === 'open' ? params.filter : null;
  const view: View = params.view === 'calendar' ? 'calendar' : 'list';

  const household = await getHousehold(session.familyId);
  // 今月を見ているときは、引き落とし日を過ぎた固定費を先に記録しておく
  if (monthKey === currentMonth) {
    await postDueRecurring({
      familyId: session.familyId,
      userId: session.userId,
      todayKey,
      context: household,
    });
  }

  /*
   * その月の記録を 1 クエリで取得し、集計と一覧の両方に使う。
   * (設計判断は docs/adr/006-aggregation.md を参照)
   */
  const [transactions, recurring, settlements] = await Promise.all([
    listMonthTransactions({ familyId: session.familyId, yearMonth: monthKey }),
    // 固定費と精算はカレンダーでだけ使う。自動の記録のあとに読む (記録した分が「これから」に残らないように)
    view === 'calendar' ? listRecurring(session.familyId) : [],
    view === 'calendar' ? listMonthSettlements({ familyId: session.familyId, yearMonth: monthKey }) : [],
  ]);
  const members = toMemberViews(household.members, session.userId);
  const summary = summarizeMonth(transactions, household.memberIds);

  const filtered = transactions.filter((tx) => {
    if (filter === 'advance') return tx.advance > 0;
    if (filter === 'open') return tx.settleStatus === 'open';
    return true;
  });
  const byDay = groupByJstDay(filtered);
  const monthLabel = formatJstMonth(`${monthKey}-01T00:00:00+09:00`);

  const buildHref = (next: { month?: string; filter?: Filter; view?: View }) => {
    const search = new URLSearchParams();
    search.set('month', next.month ?? monthKey);
    // カレンダーは常に全件を出すので、絞り込みは付けない
    if ((next.view ?? view) === 'calendar') {
      search.set('view', 'calendar');
      return `/transactions?${search.toString()}`;
    }
    const f = next.filter === undefined ? filter : next.filter;
    if (f) search.set('filter', f);
    return `/transactions?${search.toString()}`;
  };

  return (
    <>
      <AppHeader
        session={session}
        title="履歴"
        action={
          <ButtonLink href={`/transactions/report?month=${monthKey}`} size="sm" variant="soft">
            <ChartIcon size={16} strokeWidth={2.2} />
            レポート
          </ButtonLink>
        }
      />
      <PageMain>
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-3">
            <MonthSwitcher
              label={monthLabel}
              isCurrent={monthKey === currentMonth}
              prevHref={buildHref({ month: shiftMonthKey(monthKey, -1) })}
              nextHref={buildHref({ month: shiftMonthKey(monthKey, 1) })}
            />

            <div
              role="group"
              aria-label="表示のしかた"
              className="mx-auto flex w-fit gap-0.5 rounded-full bg-surface-muted p-0.5"
            >
              {VIEWS.map((option) => (
                <Link
                  key={option.value}
                  href={buildHref({ view: option.value })}
                  aria-current={view === option.value ? 'true' : undefined}
                  className={cn(
                    'flex min-h-[44px] items-center rounded-full px-5 text-sm font-bold transition-all',
                    view === option.value
                      ? 'bg-selected text-ink shadow-card'
                      : 'text-ink-faint hover:text-ink-soft',
                  )}
                >
                  {option.label}
                </Link>
              ))}
            </div>

            {/* 集計 */}
            {view === 'calendar' ? (
              <div className="flex items-baseline justify-between gap-3 px-1 pt-1">
                <p className="text-sm font-bold text-ink-soft">ふたりの支出</p>
                <Yen value={summary.total} className="text-xl font-extrabold text-ink" />
              </div>
            ) : (
              <Card className="flex flex-col gap-4 p-5">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-sm font-bold text-ink-soft">ふたりの支出</p>
                  <span className="text-xs font-semibold text-ink-faint">{summary.count}件</span>
                </div>
                <Yen
                  value={summary.total}
                  className="-mt-3 block text-[34px] font-extrabold leading-tight tracking-tight text-ink"
                />
                <BurdenBar members={members} burdenByMember={summary.burdenByMember} />
              </Card>
            )}
          </div>

          {view === 'calendar' ? (
            <CalendarView
              monthKey={monthKey}
              todayKey={todayKey}
              transactions={transactions}
              recurring={recurring}
              settlements={settlements}
              members={members}
            />
          ) : (
            <>
              <CategoryBreakdown rows={summary.byCategory} total={summary.total} />

              <section className="flex flex-col gap-4">
                {/* 絞り込み */}
                <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4" role="group" aria-label="絞り込み">
                  {FILTERS.map((option) => (
                    <Link
                      key={option.label}
                      href={buildHref({ filter: option.value })}
                      aria-current={filter === option.value ? 'true' : undefined}
                      className={cn(
                        'pressable flex min-h-[40px] shrink-0 items-center rounded-full border px-4 text-sm font-semibold',
                        filter === option.value
                          ? 'border-ink bg-ink text-on-ink'
                          : 'border-line bg-surface text-ink-soft hover:bg-surface-muted',
                      )}
                    >
                      {option.label}
                    </Link>
                  ))}
                </div>

                {/* 一覧 (日ごと) */}
                {byDay.length === 0 ? (
                  <Card>
                    <EmptyState
                      icon={<ReceiptIcon size={28} />}
                      title={filter ? '該当する記録はありません' : `${monthLabel}の記録はありません`}
                      action={
                        <ButtonLink href="/add" size="md">
                          支出を記録する
                        </ButtonLink>
                      }
                    />
                  </Card>
                ) : (
                  byDay.map(([dayKey, list]) => (
                    <div key={dayKey}>
                      <div className="flex items-baseline justify-between px-1 pb-2">
                        <h3 className="text-sm font-bold text-ink-soft">
                          {formatJstDateWithWeekday(`${dayKey}T00:00:00+09:00`)}
                        </h3>
                        <Yen
                          value={list.reduce((sum, tx) => sum + tx.amount, 0)}
                          className="text-xs font-semibold text-ink-faint"
                        />
                      </div>
                      <Card className="overflow-hidden">
                        <ul className="divide-y divide-line/70">
                          {list.map((transaction) => (
                            <li key={transaction.id}>
                              <TransactionRow transaction={transaction} members={members} showDate={false} />
                            </li>
                          ))}
                        </ul>
                      </Card>
                    </div>
                  ))
                )}
              </section>
            </>
          )}
        </div>
      </PageMain>
    </>
  );
}
