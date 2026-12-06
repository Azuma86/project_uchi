import type { CategoryId, PersonalExpense, Transaction } from '@/lib/types';

/**
 * 「自分の記録」(/me) の月のまとめ (純粋関数)。
 *
 * 自分だけの記録と、ふたりの記録のうち自分の負担額 (shares[userId]) を 1 つの並びにする。
 * ふたりの分はコピーせず表示のたびにここで計算するので、ふたりの記録を編集・削除・
 * おごりに変えても、そのまま追いつく。
 */

export type MyEntry =
  | {
      kind: 'personal';
      id: string;
      date: string;
      createdAt: string;
      categoryId: CategoryId;
      memo: string;
      /** 自分が使った額 */
      amount: number;
    }
  | {
      kind: 'shared';
      id: string;
      date: string;
      createdAt: string;
      categoryId: CategoryId;
      memo: string;
      /** 自分の負担額 */
      amount: number;
      /** ふたりの記録の支出額 (添えて見せる) */
      totalAmount: number;
    };

export type MyMonth = {
  entries: MyEntry[];
  total: number;
  count: number;
  /** 自分だけの記録の合計 */
  personalTotal: number;
  /** ふたりの記録の自分の負担の合計 (ホームの「今月の負担」の自分の額と同じ) */
  sharedTotal: number;
  byCategory: { categoryId: CategoryId; total: number; count: number }[];
};

export function buildMyMonth(params: {
  personal: readonly PersonalExpense[];
  transactions: readonly Transaction[];
  userId: string;
}): MyMonth {
  const entries: MyEntry[] = params.personal.map((expense) => ({
    kind: 'personal',
    id: expense.id,
    date: expense.date,
    createdAt: expense.createdAt,
    categoryId: expense.categoryId,
    memo: expense.memo,
    amount: expense.amount,
  }));

  for (const tx of params.transactions) {
    const share = tx.shares[params.userId] ?? 0;
    // 相手のおごり・相手の担当を相手が払ったものなど、自分の負担が無い記録は出さない
    if (share <= 0) continue;
    entries.push({
      kind: 'shared',
      id: tx.id,
      date: tx.date,
      createdAt: tx.createdAt,
      categoryId: tx.categoryId,
      memo: tx.memo,
      amount: share,
      totalAmount: tx.amount,
    });
  }

  entries.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  let personalTotal = 0;
  let sharedTotal = 0;
  const categoryMap = new Map<CategoryId, { total: number; count: number }>();
  for (const entry of entries) {
    if (entry.kind === 'personal') personalTotal += entry.amount;
    else sharedTotal += entry.amount;
    const current = categoryMap.get(entry.categoryId) ?? { total: 0, count: 0 };
    categoryMap.set(entry.categoryId, {
      total: current.total + entry.amount,
      count: current.count + 1,
    });
  }

  return {
    entries,
    total: personalTotal + sharedTotal,
    count: entries.length,
    personalTotal,
    sharedTotal,
    byCategory: [...categoryMap.entries()]
      .map(([categoryId, value]) => ({ categoryId, ...value }))
      .sort((x, y) => y.total - x.total),
  };
}
