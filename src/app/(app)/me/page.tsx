import type { Metadata } from 'next';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { listMonthPersonalExpenses } from '@/lib/data/personal-expenses';
import { postDueRecurring } from '@/lib/data/recurring';
import { listMonthTransactions } from '@/lib/data/transactions';
import {
  currentJstMonthKey,
  formatJstDateWithWeekday,
  formatJstMonth,
  groupByJstDay,
  isValidMonthKey,
  shiftMonthKey,
  todayJstDayKey,
} from '@/lib/datetime';
import { buildMyMonth } from '@/lib/money/my-month';
import { AppHeader } from '@/components/nav/app-header';
import { ButtonLink } from '@/components/ui/button';
import { Card, EmptyState, PageMain } from '@/components/ui/card';
import { LockIcon, PlusIcon, ReceiptIcon, UsersIcon } from '@/components/ui/icons';
import { MonthSwitcher } from '@/components/ui/month-switcher';
import { Yen } from '@/components/ui/yen';
import { CategoryBreakdown } from '@/features/money/category-breakdown';
import { MyExpenseRow } from '@/features/personal/my-expense-row';

export const metadata: Metadata = { title: '自分の記録' };
export const dynamic = 'force-dynamic';

/**
 * 自分の記録。
 * 自分だけの記録 (相手には見えない) と、ふたりの記録のうち自分の負担額を合わせて、月ごとに見せる。
 * ふたりの分は表示のたびにその月のふたりの記録から計算する (src/lib/money/my-month.ts)。
 */
export default async function MePage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const session = await requireSession();
  const params = await searchParams;
  const currentMonth = currentJstMonthKey();
  const monthKey = params.month && isValidMonthKey(params.month) ? params.month : currentMonth;

  // 今月を見ているときは、引き落とし日を過ぎた固定費を先に記録しておく
  // (ホームの「今月の負担」と自分の負担の額をそろえるため)
  if (monthKey === currentMonth) {
    const household = await getHousehold(session.familyId);
    await postDueRecurring({
      familyId: session.familyId,
      userId: session.userId,
      todayKey: todayJstDayKey(),
      context: household,
    });
  }

  const [personal, transactions] = await Promise.all([
    listMonthPersonalExpenses({ userId: session.userId, yearMonth: monthKey }),
    listMonthTransactions({ familyId: session.familyId, yearMonth: monthKey }),
  ]);
  const month = buildMyMonth({ personal, transactions, userId: session.userId });
  const byDay = groupByJstDay(month.entries);
  const monthLabel = formatJstMonth(`${monthKey}-01T00:00:00+09:00`);
  const monthHref = (key: string) => `/me?month=${key}`;

  return (
    <>
      <AppHeader
        session={session}
        title="自分の記録"
        backHref="/home"
        action={
          <ButtonLink href="/add?scope=me" size="sm" variant="soft">
            <PlusIcon size={16} strokeWidth={2.2} />
            記録
          </ButtonLink>
        }
      />
      <PageMain>
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-3">
            <MonthSwitcher
              label={monthLabel}
              isCurrent={monthKey === currentMonth}
              prevHref={monthHref(shiftMonthKey(monthKey, -1))}
              nextHref={monthHref(shiftMonthKey(monthKey, 1))}
            />

            <Card className="flex flex-col gap-4 p-5">
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-sm font-bold text-ink-soft">自分の支出</p>
                <span className="text-xs font-semibold text-ink-faint">{month.count}件</span>
              </div>
              <Yen
                value={month.total}
                className="-mt-3 block text-[34px] font-extrabold leading-tight tracking-tight text-ink"
              />
              <dl className="flex flex-col gap-2 border-t border-line/70 pt-3 text-sm">
                <div className="flex items-center gap-2">
                  <dt className="flex flex-1 items-center gap-1.5 font-semibold text-ink-soft">
                    <LockIcon size={16} />
                    自分だけの記録
                  </dt>
                  <dd>
                    <Yen value={month.personalTotal} className="font-bold text-ink" />
                  </dd>
                </div>
                <div className="flex items-center gap-2">
                  <dt className="flex flex-1 items-center gap-1.5 font-semibold text-ink-soft">
                    <UsersIcon size={16} />
                    ふたりの支出の自分の負担
                  </dt>
                  <dd>
                    <Yen value={month.sharedTotal} className="font-bold text-ink" />
                  </dd>
                </div>
              </dl>
            </Card>
            <p className="flex items-start gap-2 px-1 text-xs leading-relaxed text-ink-faint">
              <LockIcon size={14} className="mt-0.5" />
              この画面と自分だけの記録は、あなたにだけ見えます。
            </p>
          </div>

          <CategoryBreakdown rows={month.byCategory} total={month.total} />

          <section className="flex flex-col gap-4">
            {byDay.length === 0 ? (
              <Card>
                <EmptyState
                  icon={<ReceiptIcon size={28} />}
                  title={`${monthLabel}の記録はありません`}
                  description="自分だけの支出は、記録の画面で「自分だけ」を選ぶと残せます。"
                  action={
                    <ButtonLink href="/add?scope=me" size="md">
                      自分だけの支出を記録する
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
                      value={list.reduce((sum, entry) => sum + entry.amount, 0)}
                      className="text-xs font-semibold text-ink-faint"
                    />
                  </div>
                  <Card className="overflow-hidden">
                    <ul className="divide-y divide-line/70">
                      {list.map((entry) => (
                        <li key={`${entry.kind}-${entry.id}`}>
                          <MyExpenseRow entry={entry} />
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
