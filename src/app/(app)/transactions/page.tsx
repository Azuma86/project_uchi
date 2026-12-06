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
import { formatYen } from '@/lib/format';
import { toMemberViews } from '@/lib/members';
import { CATEGORY_EMOJI, CATEGORY_LABEL, type Transaction } from '@/lib/types';
import { AppHeader } from '@/components/nav/app-header';
import { Card, CardHeader, EmptyState } from '@/components/ui/card';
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
      <main className="mx-auto w-full max-w-3xl px-4 py-4">
        <div className="flex flex-col gap-4 pb-4">
          {/* 月の切り替え */}
          <nav className="flex items-center justify-between" aria-label="月の切り替え">
            <MonthLink href={buildHref({ month: shiftMonthKey(monthKey, -1) })} arrow="‹" label="前の月" />
            <h2 className="text-lg font-bold text-ink">{monthLabel}</h2>
            <MonthLink href={buildHref({ month: shiftMonthKey(monthKey, 1) })} arrow="›" label="次の月" />
          </nav>

          {/* 集計 */}
          <Card className="flex flex-col gap-3 p-4">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-sm text-ink-soft">ふたりの支出（{summary.count}件）</p>
              <p className="tabular text-2xl font-bold text-ink">{formatYen(summary.total)}</p>
            </div>
            <BurdenBar members={members} burdenByMember={summary.burdenByMember} />
          </Card>

          {summary.byCategory.length > 0 ? (
            <Card>
              <CardHeader title="カテゴリ別" />
              <ul className="flex flex-col gap-2 p-4">
                {summary.byCategory.map((row) => {
                  const ratio = summary.total > 0 ? row.total / summary.total : 0;
                  return (
                    <li key={row.categoryId} className="flex items-center gap-3">
                      <span className="w-6 text-center" aria-hidden>
                        {CATEGORY_EMOJI[row.categoryId]}
                      </span>
                      <span className="w-24 shrink-0 truncate text-sm text-ink-soft">
                        {CATEGORY_LABEL[row.categoryId]}
                      </span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-muted">
                        <span
                          className="block h-full rounded-full bg-brand/70"
                          style={{ width: `${Math.max(4, Math.round(ratio * 100))}%` }}
                        />
                      </span>
                      <span className="tabular w-20 shrink-0 text-right text-sm font-medium text-ink">
                        {formatYen(row.total)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </Card>
          ) : null}

          {/* 絞り込み */}
          <div className="flex gap-2 overflow-x-auto pb-1">
            {FILTERS.map((option) => (
              <Link
                key={option.label}
                href={buildHref({ filter: option.value })}
                className={cn(
                  'shrink-0 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors',
                  filter === option.value
                    ? 'border-brand bg-brand text-white'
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
                icon="🧾"
                title={filter ? '該当する記録はありません' : `${monthLabel}の記録はありません`}
                action={
                  <ButtonLink href="/add" size="sm">
                    支出を記録する
                  </ButtonLink>
                }
              />
            </Card>
          ) : (
            byDay.map(([dayKey, list]) => (
              <Card key={dayKey}>
                <div className="flex items-center justify-between border-b border-line px-4 py-2">
                  <h3 className="text-sm font-semibold text-ink-soft">
                    {formatJstDateWithWeekday(`${dayKey}T00:00:00+09:00`)}
                  </h3>
                  <span className="tabular text-sm text-ink-faint">
                    {formatYen(list.reduce((sum, tx) => sum + tx.amount, 0))}
                  </span>
                </div>
                <ul className="divide-y divide-line">
                  {list.map((transaction) => (
                    <li key={transaction.id}>
                      <TransactionRow transaction={transaction} members={members} showDate={false} />
                    </li>
                  ))}
                </ul>
              </Card>
            ))
          )}
        </div>
      </main>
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

function MonthLink({ href, arrow, label }: { href: string; arrow: string; label: string }) {
  return (
    <Link
      href={href}
      aria-label={label}
      className="flex h-11 w-11 items-center justify-center rounded-full text-xl text-ink-soft transition-colors hover:bg-surface-muted"
    >
      {arrow}
    </Link>
  );
}
