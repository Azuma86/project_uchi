import { summarizeMonth } from '@/lib/money/balance';
import { annualAmount } from '@/lib/money/recurring';
import type { CategoryId, RecurringItem, Transaction } from '@/lib/types';

/**
 * レポート画面の集計 (純粋関数)。
 * 期間の記録をまとめて 1 クエリで読み、ここで月・カテゴリ・固定費ごとに分ける。
 */

export type MonthPoint = {
  monthKey: string;
  total: number;
  count: number;
  /** 各人の負担額 (shares の合計) */
  burdenByMember: Record<string, number>;
};

/** 月ごとの合計。months の順に並べ、記録の無い月も 0 で返す。 */
export function monthlyTrend(
  transactions: readonly Pick<Transaction, 'yearMonth' | 'amount' | 'shares' | 'categoryId'>[],
  months: readonly string[],
  memberIds: readonly string[],
): MonthPoint[] {
  return months.map((monthKey) => {
    const summary = summarizeMonth(
      transactions.filter((tx) => tx.yearMonth === monthKey),
      memberIds,
    );
    return {
      monthKey,
      total: summary.total,
      count: summary.count,
      burdenByMember: summary.burdenByMember,
    };
  });
}

/**
 * 月の平均と、平均に使った月の数。記録の無い月 (使い始める前の月) は数えない。
 * 途中の月 (今月) は呼び出す側で除いて渡す。記録のある月が無ければ null。
 */
export function averageOfRecordedMonths(
  points: readonly Pick<MonthPoint, 'total' | 'count'>[],
): { average: number; months: number } | null {
  const recorded = points.filter((point) => point.count > 0);
  if (recorded.length === 0) return null;
  const sum = recorded.reduce((total, point) => total + point.total, 0);
  return { average: Math.round(sum / recorded.length), months: recorded.length };
}

export type CategoryComparison = {
  categoryId: CategoryId;
  total: number;
  previousTotal: number;
  /** total − previousTotal */
  diff: number;
};

/**
 * カテゴリ別の前月比。どちらかの月に支出のあるカテゴリを、今月の多い順に並べる。
 * 今月が同じなら前月の多い順 (今月 0 円で前月だけあったものは下にまとまる)。
 */
export function compareCategories(
  current: readonly Pick<Transaction, 'amount' | 'categoryId'>[],
  previous: readonly Pick<Transaction, 'amount' | 'categoryId'>[],
): CategoryComparison[] {
  const totals = new Map<CategoryId, { total: number; previousTotal: number }>();
  for (const tx of current) {
    const row = totals.get(tx.categoryId) ?? { total: 0, previousTotal: 0 };
    row.total += tx.amount;
    totals.set(tx.categoryId, row);
  }
  for (const tx of previous) {
    const row = totals.get(tx.categoryId) ?? { total: 0, previousTotal: 0 };
    row.previousTotal += tx.amount;
    totals.set(tx.categoryId, row);
  }
  return [...totals.entries()]
    .map(([categoryId, row]) => ({ categoryId, ...row, diff: row.total - row.previousTotal }))
    .sort((x, y) => y.total - x.total || y.previousTotal - x.previousTotal);
}

export type AnnualFixedCost<T> = {
  item: T;
  /** 1 年あたりの金額。金額が毎回変わり、期間内に記録も無ければ null */
  annual: number | null;
  /** 金額が毎回変わるものを、期間内の記録から見積もったか */
  estimated: boolean;
};

/**
 * 年間の固定費の見込み。止めている固定費は含めない。
 *
 * 金額の決まっているものは登録した金額から計算する (annualAmount)。
 * 毎回入力するもの (電気代など) は、期間内にその固定費から作られた記録の平均から見積もる:
 * 毎月なら平均 × 12、毎年なら平均をそのまま 1 年分とする。
 * 1 年あたりの多い順に並べ、見積もれないものは最後に置く。
 */
export function annualFixedCosts<
  T extends Pick<RecurringItem, 'id' | 'amount' | 'frequency' | 'active'>,
>(
  items: readonly T[],
  transactions: readonly Pick<Transaction, 'recurringId' | 'amount'>[],
): { rows: AnnualFixedCost<T>[]; total: number; unknownCount: number } {
  const postedAmounts = new Map<string, number[]>();
  for (const tx of transactions) {
    if (!tx.recurringId) continue;
    const list = postedAmounts.get(tx.recurringId);
    if (list) list.push(tx.amount);
    else postedAmounts.set(tx.recurringId, [tx.amount]);
  }

  const rows: AnnualFixedCost<T>[] = items
    .filter((item) => item.active)
    .map((item) => {
      const fixed = annualAmount(item);
      if (fixed !== null) return { item, annual: fixed, estimated: false };
      const posted = postedAmounts.get(item.id);
      if (!posted || posted.length === 0) return { item, annual: null, estimated: false };
      const average = posted.reduce((sum, amount) => sum + amount, 0) / posted.length;
      const annual = Math.round(item.frequency === 'monthly' ? average * 12 : average);
      return { item, annual, estimated: true };
    })
    .sort((x, y) => (y.annual ?? -1) - (x.annual ?? -1));

  return {
    rows,
    total: rows.reduce((sum, row) => sum + (row.annual ?? 0), 0),
    unknownCount: rows.filter((row) => row.annual === null).length,
  };
}
