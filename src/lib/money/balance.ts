import type { CategoryId, Transaction } from '@/lib/types';

/**
 * 立替の差し引きと、月ごとの負担の集計 (純粋関数)。
 */

export type NetBalance = {
  /** 払う人 (立替を返す人) */
  fromUserId: string;
  /** 受け取る人 */
  toUserId: string;
  amount: number;
};

/**
 * 未精算の記録から、ふたりの貸し借りを差し引きする。
 *
 * 「払った人」と「負担した人」が違う分 (shares のうち払った人以外の分) が、
 * 負担した人から払った人への借りになる。お互いの借りを相殺して、
 * 最後にどちらがいくら返せばよいかだけを返す。貸し借りが無ければ null。
 */
export function computeNetBalance(
  transactions: readonly Pick<Transaction, 'paidBy' | 'shares'>[],
  memberIds: readonly string[],
): NetBalance | null {
  const [a, b] = memberIds;
  if (!a || !b) return null;

  // a から見た差し引き。プラスなら b が a に返す。
  let position = 0;
  for (const tx of transactions) {
    for (const [userId, share] of Object.entries(tx.shares)) {
      if (userId === tx.paidBy || share <= 0) continue;
      if (tx.paidBy === a && userId === b) position += share;
      else if (tx.paidBy === b && userId === a) position -= share;
    }
  }

  if (position > 0) return { fromUserId: b, toUserId: a, amount: position };
  if (position < 0) return { fromUserId: a, toUserId: b, amount: -position };
  return null;
}

export type MonthSummary = {
  total: number;
  count: number;
  /** 各人の負担額 (shares の合計)。払った額ではない。 */
  burdenByMember: Record<string, number>;
  byCategory: { categoryId: CategoryId; total: number; count: number }[];
};

/** その月の支出を集計する。読み取りは一覧表示と共通の 1 クエリで済ませる。 */
export function summarizeMonth(
  transactions: readonly Pick<Transaction, 'amount' | 'shares' | 'categoryId'>[],
  memberIds: readonly string[],
): MonthSummary {
  const burdenByMember: Record<string, number> = Object.fromEntries(
    memberIds.map((id) => [id, 0]),
  );
  const categoryMap = new Map<CategoryId, { total: number; count: number }>();
  let total = 0;

  for (const tx of transactions) {
    total += tx.amount;
    for (const [userId, share] of Object.entries(tx.shares)) {
      burdenByMember[userId] = (burdenByMember[userId] ?? 0) + share;
    }
    const current = categoryMap.get(tx.categoryId) ?? { total: 0, count: 0 };
    categoryMap.set(tx.categoryId, { total: current.total + tx.amount, count: current.count + 1 });
  }

  return {
    total,
    count: transactions.length,
    burdenByMember,
    byCategory: [...categoryMap.entries()]
      .map(([categoryId, value]) => ({ categoryId, ...value }))
      .sort((x, y) => y.total - x.total),
  };
}

/** 負担の割合 (0〜100 の整数)。合計が 0 なら null。 */
export function burdenPercent(part: number, total: number): number | null {
  if (total <= 0) return null;
  return Math.round((part / total) * 100);
}
