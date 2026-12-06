import type { Metadata } from 'next';
import Link from 'next/link';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { listRecurring, postDueRecurring } from '@/lib/data/recurring';
import { listTransactionsForMonths } from '@/lib/data/transactions';
import {
  annualFixedCosts,
  averageOfRecordedMonths,
  compareCategories,
  monthlyTrend,
  type CategoryComparison,
} from '@/lib/money/report';
import { currentJstMonthKey, formatJstMonth, isValidMonthKey, shiftMonthKey, todayJstDayKey } from '@/lib/datetime';
import { formatNumber, formatYen } from '@/lib/format';
import { CATEGORY_LABEL } from '@/lib/types';
import { AppHeader } from '@/components/nav/app-header';
import { Card, EmptyState, PageMain, SectionHeader } from '@/components/ui/card';
import { CategoryIcon } from '@/components/ui/category-icon';
import { ChartIcon, InfoIcon, RepeatIcon } from '@/components/ui/icons';
import { MonthSwitcher } from '@/components/ui/month-switcher';
import { Yen } from '@/components/ui/yen';
import { ButtonLink } from '@/components/ui/button';
import { cn } from '@/lib/cn';

export const metadata: Metadata = { title: 'レポート' };
export const dynamic = 'force-dynamic';

/** 推移に並べる月の数 (選んだ月を含めて、さかのぼる) */
const TREND_MONTHS = 6;

export default async function ReportPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const session = await requireSession();
  const params = await searchParams;
  const todayKey = todayJstDayKey();
  const currentMonth = currentJstMonthKey();

  // 先の月は記録が無いので、今月までに限る
  const monthKey =
    params.month && isValidMonthKey(params.month) && params.month <= currentMonth ? params.month : currentMonth;
  const months = Array.from({ length: TREND_MONTHS }, (_, i) => shiftMonthKey(monthKey, i - (TREND_MONTHS - 1)));
  const previousMonth = shiftMonthKey(monthKey, -1);

  const household = await getHousehold(session.familyId);
  // 今月を含むときは、引き落とし日を過ぎた固定費を先に記録しておく (履歴と同じ)
  if (monthKey === currentMonth) {
    await postDueRecurring({ familyId: session.familyId, userId: session.userId, todayKey, context: household });
  }

  /*
   * 6 か月分の記録を 1 クエリで読み、推移・前月比・固定費の見積もりのすべてに使う。
   * (設計判断は docs/adr/007-report-aggregation.md を参照)
   */
  const [transactions, recurring] = await Promise.all([
    listTransactionsForMonths({ familyId: session.familyId, yearMonths: months }),
    listRecurring(session.familyId),
  ]);

  const trend = monthlyTrend(transactions, months, household.memberIds);
  const selected = trend[trend.length - 1];
  const previous = trend[trend.length - 2];
  const isCurrent = monthKey === currentMonth;
  // 今月はまだ途中なので、平均には入れない (月の前半に開くと平均が下がって見えるため)
  const average = averageOfRecordedMonths(isCurrent ? trend.slice(0, -1) : trend);
  const hasJanuary = months.some((month, i) => i > 0 && month.endsWith('-01'));
  const maxTotal = Math.max(...trend.map((point) => point.total), 1);
  const comparison = compareCategories(
    transactions.filter((tx) => tx.yearMonth === monthKey),
    transactions.filter((tx) => tx.yearMonth === previousMonth),
  );
  const fixed = annualFixedCosts(recurring, transactions);

  const monthLabel = formatJstMonth(`${monthKey}-01T00:00:00+09:00`);
  const previousLabel = shortMonthLabel(previousMonth);
  const href = (month: string) => `/transactions/report?month=${month}`;

  return (
    <>
      <AppHeader session={session} title="レポート" backHref={`/transactions?month=${monthKey}`} />
      <PageMain>
        <div className="flex flex-col gap-6">
          <MonthSwitcher
            label={monthLabel}
            isCurrent={isCurrent}
            prevHref={href(previousMonth)}
            nextHref={isCurrent ? undefined : href(shiftMonthKey(monthKey, 1))}
          />

          {/* 月ごとの推移 */}
          <section>
            <SectionHeader title="月ごとの推移" meta={`${TREND_MONTHS}か月`} />
            <Card className="flex flex-col gap-5 p-5">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs font-bold text-ink-soft">
                    {shortMonthLabel(monthKey)}の支出{isCurrent ? '（途中）' : ''}
                  </p>
                  <Yen value={selected?.total ?? 0} className="mt-1 block text-2xl font-extrabold text-ink" />
                  {previous && previous.count > 0 ? (
                    <p className="mt-0.5 text-xs text-ink-faint">
                      {/* 途中の月の差は「減った」と読み違えやすいので、前月の額だけを出す */}
                      {isCurrent ? `${previousLabel}は ` : `${previousLabel}より `}
                      {isCurrent ? (
                        <Yen value={previous.total} />
                      ) : (
                        <DiffYen value={(selected?.total ?? 0) - previous.total} />
                      )}
                    </p>
                  ) : null}
                </div>
                <div>
                  <p className="text-xs font-bold text-ink-soft">月の平均</p>
                  {average !== null ? (
                    <Yen value={average.average} className="mt-1 block text-2xl font-extrabold text-ink" />
                  ) : (
                    <p className="mt-1 text-2xl font-extrabold text-ink-faint">—</p>
                  )}
                  <p className="mt-0.5 text-xs text-ink-faint">
                    {average !== null ? `記録のある${average.months}か月の平均` : 'まだ記録のある月がありません'}
                  </p>
                </div>
              </div>

              <ol className="grid grid-cols-6 items-end gap-1.5" aria-label="月ごとの支出">
                {trend.map((point) => {
                  const isSelected = point.monthKey === monthKey;
                  const isJanuary = point.monthKey.endsWith('-01');
                  const height = point.total > 0 ? Math.max(4, Math.round((point.total / maxTotal) * 100)) : 0;
                  return (
                    <li key={point.monthKey}>
                      <Link
                        href={href(point.monthKey)}
                        aria-current={isSelected ? 'true' : undefined}
                        aria-label={`${formatJstMonth(`${point.monthKey}-01T00:00:00+09:00`)} ${formatYen(point.total)}`}
                        className="pressable flex flex-col items-center gap-1.5 rounded-xl px-0.5 pb-1 pt-2 hover:bg-surface-muted"
                      >
                        <span className="tabular text-[11px] font-semibold leading-none text-ink-faint">
                          {/* 記録の無い月は数字を出さない (高さは揃える) */}
                          {point.total > 0 ? compactYen(point.total) : ' '}
                        </span>
                        <span className="flex h-28 w-full items-end justify-center">
                          <span
                            className={cn(
                              'block w-full max-w-8 rounded-t-md',
                              isSelected ? 'bg-ink' : 'bg-ink-soft/30',
                            )}
                            style={{ height: `${height}%` }}
                          />
                        </span>
                        <span
                          className={cn(
                            'text-xs leading-none',
                            isSelected ? 'font-bold text-ink' : 'font-semibold text-ink-faint',
                          )}
                        >
                          {Number(point.monthKey.slice(5, 7))}月
                        </span>
                        {/* 年をまたぐときは 1 月の下に年を添える */}
                        {hasJanuary ? (
                          <span className="tabular text-[10px] leading-none text-ink-faint">
                            {isJanuary ? point.monthKey.slice(0, 4) : '\u00a0'}
                          </span>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ol>
            </Card>
          </section>

          {/* カテゴリ別の前月比 */}
          <section>
            <SectionHeader
              title="カテゴリ別の前月比"
              // 比べる月は各行の「11月 ¥…」で分かるので、今月は「途中」であることを優先して出す
              meta={isCurrent ? `${shortMonthLabel(monthKey)}は途中` : `${previousLabel}と比べて`}
            />
            <Card>
              {comparison.length === 0 ? (
                <EmptyState
                  icon={<ChartIcon size={28} />}
                  title={`${shortMonthLabel(monthKey)}と${previousLabel}の記録はありません`}
                  action={
                    isCurrent ? (
                      <ButtonLink href="/add" size="md" variant="soft">
                        支出を記録する
                      </ButtonLink>
                    ) : undefined
                  }
                />
              ) : (
                <ul className="divide-y divide-line/70">
                  {comparison.map((row) => (
                    <CategoryRow key={row.categoryId} row={row} previousLabel={previousLabel} />
                  ))}
                </ul>
              )}
            </Card>
          </section>

          {/* 年間の固定費 */}
          <section>
            <SectionHeader title="年間の固定費" href="/fixed-costs" linkLabel="固定費" />
            <Card className="overflow-hidden">
              {fixed.rows.length === 0 ? (
                <EmptyState
                  icon={<RepeatIcon size={28} />}
                  title="固定費はまだありません"
                  description="家賃・光熱費・サブスクなどを登録すると、1年でいくらかかるかが分かります"
                  action={
                    <ButtonLink href="/fixed-costs/new" size="md">
                      固定費を追加する
                    </ButtonLink>
                  }
                />
              ) : (
                <>
                  <div className="border-b border-line/70 p-4">
                    <p className="text-xs font-bold text-ink-soft">1年あたりの見込み</p>
                    <Yen value={fixed.total} className="mt-1 block text-2xl font-extrabold text-ink" />
                    <p className="mt-0.5 text-xs text-ink-faint">
                      月あたり <Yen value={Math.round(fixed.total / 12)} />
                    </p>
                  </div>
                  <ul className="divide-y divide-line/70">
                    {fixed.rows.map(({ item, annual, estimated }) => (
                      <li key={item.id} className="flex min-h-[60px] items-center gap-3 px-4 py-3">
                        <CategoryIcon categoryId={item.categoryId} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[15px] font-semibold text-ink">{item.name}</p>
                          <p className="mt-0.5 truncate text-xs text-ink-faint">
                            {item.frequency === 'monthly' ? '毎月' : '毎年'}
                            {item.amount !== null ? (
                              <>
                                {' '}
                                <Yen value={item.amount} />
                              </>
                            ) : estimated ? (
                              '・実績から見積もり'
                            ) : (
                              '・まだ記録がありません'
                            )}
                          </p>
                        </div>
                        {annual !== null ? (
                          <Yen value={annual} className="shrink-0 text-base font-bold text-ink" />
                        ) : (
                          <span className="shrink-0 text-sm font-semibold text-ink-faint">—</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </Card>
            {fixed.rows.length > 0 ? (
              <p className="mt-3 flex items-start gap-2 px-1 text-xs leading-relaxed text-ink-faint">
                <InfoIcon size={16} className="mt-px" />
                <span>
                  金額が毎回変わる固定費は、この{TREND_MONTHS}か月の記録の平均から見積もっています。
                  {fixed.unknownCount > 0
                    ? `記録のない${fixed.unknownCount}件は合計に入っていません。`
                    : null}
                </span>
              </p>
            ) : null}
          </section>
        </div>
      </PageMain>
    </>
  );
}

function CategoryRow({ row, previousLabel }: { row: CategoryComparison; previousLabel: string }) {
  return (
    <li className="flex min-h-[60px] items-center gap-3 px-4 py-3">
      <CategoryIcon categoryId={row.categoryId} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-ink">{CATEGORY_LABEL[row.categoryId]}</p>
        <p className="mt-0.5 truncate text-xs text-ink-faint">
          {previousLabel} <Yen value={row.previousTotal} />
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end">
        <Yen value={row.total} className="text-sm font-bold text-ink" />
        <DiffYen value={row.diff} className="mt-0.5 text-xs font-semibold text-ink-soft" />
      </div>
    </li>
  );
}

/** "2026-11" → "11月" */
function shortMonthLabel(monthKey: string): string {
  return `${Number(monthKey.slice(5, 7))}月`;
}

/** 差額の表示。色ではなく記号で増減を伝える (赤や緑は別の意味に使っているため) */
function DiffYen({ value, className }: { value: number; className?: string }) {
  if (value === 0) return <span className={className}>±0</span>;
  return (
    <span className={className}>
      {value > 0 ? <span aria-hidden>+</span> : null}
      <Yen value={value} />
    </span>
  );
}

/** 棒グラフの上に出す短い金額 ("12.3万" / "8,400") */
function compactYen(amount: number): string {
  if (amount >= 10000) {
    const man = amount / 10000;
    return `${man >= 100 ? Math.round(man) : Math.round(man * 10) / 10}万`;
  }
  return formatNumber(amount);
}
