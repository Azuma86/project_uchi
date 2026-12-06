import type { Metadata } from 'next';
import Link from 'next/link';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { postDueRecurring } from '@/lib/data/recurring';
import { listMonthTransactions } from '@/lib/data/transactions';
import { summarizeMonth } from '@/lib/money/balance';
import {
  currentJstMonthKey,
  formatJstDateWithWeekday,
  formatJstMonth,
  isValidMonthKey,
  jstDayKey,
  shiftMonthKey,
  todayJstDayKey,
} from '@/lib/datetime';
import { toMemberViews } from '@/lib/members';
import { CATEGORY_LABEL, type Transaction } from '@/lib/types';
import { AppHeader } from '@/components/nav/app-header';
import { Card, EmptyState, PageMain, SectionHeader } from '@/components/ui/card';
import { CategoryIcon } from '@/components/ui/category-icon';
import { ChevronLeftIcon, ChevronRightIcon, ReceiptIcon } from '@/components/ui/icons';
import { Yen } from '@/components/ui/yen';
import { ButtonLink } from '@/components/ui/button';
import { BurdenBar } from '@/features/money/burden-bar';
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

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; filter?: string }>;
}) {
  const session = await requireSession();
  const params = await searchParams;
  const todayKey = todayJstDayKey();
  const currentMonth = currentJstMonthKey();

  const monthKey = params.month && isValidMonthKey(params.month) ? params.month : currentMonth;
  const filter: Filter = params.filter === 'advance' || params.filter === 'open' ? params.filter : null;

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
  const transactions = await listMonthTransactions({ familyId: session.familyId, yearMonth: monthKey });
  const members = toMemberViews(household.members, session.userId);
  const summary = summarizeMonth(transactions, household.memberIds);

  const filtered = transactions.filter((tx) => {
    if (filter === 'advance') return tx.advance > 0;
    if (filter === 'open') return tx.settleStatus === 'open';
    return true;
  });
  const byDay = groupByDay(filtered);
  const monthLabel = formatJstMonth(`${monthKey}-01T00:00:00+09:00`);

  const buildHref = (next: { month?: string; filter?: Filter }) => {
    const search = new URLSearchParams();
    search.set('month', next.month ?? monthKey);
    const f = next.filter === undefined ? filter : next.filter;
    if (f) search.set('filter', f);
    return `/transactions?${search.toString()}`;
  };

  return (
    <>
      <AppHeader session={session} title="履歴" />
      <PageMain>
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-3">
            {/* 月の切り替え */}
            <nav
              className="flex items-center justify-between rounded-2xl border border-line/70 bg-surface p-1 shadow-card"
              aria-label="月の切り替え"
            >
              <MonthLink href={buildHref({ month: shiftMonthKey(monthKey, -1) })} direction="prev" />
              <h2 className="text-[17px] font-bold text-ink">
                {monthLabel}
                {monthKey === currentMonth ? (
                  <span className="ml-2 align-middle text-xs font-semibold text-brand">今月</span>
                ) : null}
              </h2>
              <MonthLink href={buildHref({ month: shiftMonthKey(monthKey, 1) })} direction="next" />
            </nav>

            {/* 集計 */}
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
          </div>

          {summary.byCategory.length > 0 ? (
            <section>
              <SectionHeader title="カテゴリ別" />
              <Card>
                <ul className="flex flex-col gap-3.5 p-4">
                  {summary.byCategory.map((row) => {
                    const ratio = summary.total > 0 ? row.total / summary.total : 0;
                    return (
                      <li key={row.categoryId} className="flex items-center gap-3">
                        <CategoryIcon categoryId={row.categoryId} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="truncate text-sm font-semibold text-ink">
                              {CATEGORY_LABEL[row.categoryId]}
                            </span>
                            <span className="flex items-baseline gap-2">
                              <span className="tabular text-xs text-ink-faint">
                                {Math.round(ratio * 100)}%
                              </span>
                              <Yen value={row.total} className="text-sm font-bold text-ink" />
                            </span>
                          </div>
                          <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-surface-muted">
                            <span
                              className="block h-full rounded-full bg-ink-soft/45"
                              style={{ width: `${Math.max(3, Math.round(ratio * 100))}%` }}
                            />
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            </section>
          ) : null}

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
                      ? 'border-ink bg-ink text-white'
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
        </div>
      </PageMain>
    </>
  );
}

/** 日付キーごとにまとめる (記録はすでに新しい順に並んでいる) */
function groupByDay(transactions: Transaction[]): [string, Transaction[]][] {
  const map = new Map<string, Transaction[]>();
  for (const tx of transactions) {
    const key = jstDayKey(tx.date);
    const list = map.get(key);
    if (list) list.push(tx);
    else map.set(key, [tx]);
  }
  return [...map.entries()];
}

function MonthLink({ href, direction }: { href: string; direction: 'prev' | 'next' }) {
  return (
    <Link
      href={href}
      aria-label={direction === 'prev' ? '前の月' : '次の月'}
      className="pressable flex h-11 w-11 items-center justify-center rounded-xl text-ink-soft hover:bg-surface-muted"
    >
      {direction === 'prev' ? <ChevronLeftIcon size={22} /> : <ChevronRightIcon size={22} />}
    </Link>
  );
}
