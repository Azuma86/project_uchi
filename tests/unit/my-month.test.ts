import { describe, expect, it } from 'vitest';
import { buildMyMonth } from '@/lib/money/my-month';
import { summarizeMonth } from '@/lib/money/balance';
import type { PersonalExpense, Transaction } from '@/lib/types';

/**
 * 「自分の記録」の月のまとめ。
 * 自分だけの記録はそのまま、ふたりの記録は自分の負担額 (shares[自分]) だけを足す。
 */

const ME = 'user-me';
const PARTNER = 'user-partner';

function personal(overrides: Partial<PersonalExpense>): PersonalExpense {
  return {
    id: 'p1',
    date: '2026-12-05T15:00:00.000Z',
    yearMonth: '2026-12',
    amount: 1000,
    categoryId: 'hobby',
    memo: '',
    createdAt: '2026-12-06T01:00:00.000Z',
    updatedAt: '2026-12-06T01:00:00.000Z',
    ...overrides,
  };
}

function shared(overrides: Partial<Transaction>): Transaction {
  return {
    id: 't1',
    familyId: 'fam',
    date: '2026-12-05T15:00:00.000Z',
    yearMonth: '2026-12',
    amount: 5001,
    categoryId: 'dining',
    memo: '',
    paidBy: ME,
    burdenMode: 'rule',
    shares: { [ME]: 2501, [PARTNER]: 2500 },
    advance: 2500,
    settleStatus: 'open',
    settlementId: null,
    recurringId: null,
    receiptStoragePath: null,
    comments: [],
    commentUnreadBy: [],
    createdBy: ME,
    createdAt: '2026-12-06T01:00:00.000Z',
    updatedAt: '2026-12-06T01:00:00.000Z',
    ...overrides,
  };
}

describe('buildMyMonth (自分の記録の月のまとめ)', () => {
  it('ふたりの記録は支出額ではなく自分の負担額を足す', () => {
    const result = buildMyMonth({ personal: [], transactions: [shared({})], userId: ME });
    expect(result.sharedTotal).toBe(2501);
    expect(result.total).toBe(2501);
    expect(result.entries[0]).toMatchObject({ kind: 'shared', amount: 2501, totalAmount: 5001 });
  });

  it('相手から見ると、同じ記録の相手の負担額になる', () => {
    const result = buildMyMonth({ personal: [], transactions: [shared({})], userId: PARTNER });
    expect(result.sharedTotal).toBe(2500);
  });

  it('自分の負担が 0 円の記録と、自分のキーが無い記録は出さない', () => {
    const result = buildMyMonth({
      personal: [],
      transactions: [
        // 相手のおごり
        shared({ id: 'treat', paidBy: PARTNER, shares: { [PARTNER]: 3000, [ME]: 0 } }),
        // 自分が加わる前 (相手だけの負担)
        shared({ id: 'solo', paidBy: PARTNER, shares: { [PARTNER]: 1200 } }),
      ],
      userId: ME,
    });
    expect(result.entries).toEqual([]);
    expect(result.total).toBe(0);
    expect(result.count).toBe(0);
  });

  it('合計 = 自分だけ + ふたりの負担。カテゴリ別には両方が入り、多い順に並ぶ', () => {
    const result = buildMyMonth({
      personal: [
        personal({ id: 'p1', amount: 1000, categoryId: 'hobby' }),
        personal({ id: 'p2', amount: 800, categoryId: 'dining' }),
      ],
      transactions: [
        shared({ id: 't1' }), // dining で自分の負担 2501
        shared({ id: 't2', amount: 3240, categoryId: 'food', shares: { [ME]: 0, [PARTNER]: 3240 } }),
      ],
      userId: ME,
    });
    expect(result.personalTotal).toBe(1800);
    expect(result.sharedTotal).toBe(2501);
    expect(result.total).toBe(result.personalTotal + result.sharedTotal);
    expect(result.count).toBe(3);
    expect(result.byCategory).toEqual([
      { categoryId: 'dining', total: 3301, count: 2 },
      { categoryId: 'hobby', total: 1000, count: 1 },
    ]);
  });

  it('ふたりの負担の合計は、ふたりの月の集計の自分の負担額と一致する', () => {
    const transactions = [
      shared({ id: 't1' }),
      shared({ id: 't2', amount: 3240, categoryId: 'food', shares: { [ME]: 0, [PARTNER]: 3240 } }),
      shared({ id: 't3', amount: 80000, categoryId: 'rent', shares: { [ME]: 80000, [PARTNER]: 0 } }),
    ];
    const result = buildMyMonth({ personal: [], transactions, userId: ME });
    const summary = summarizeMonth(transactions, [ME, PARTNER]);
    expect(result.sharedTotal).toBe(summary.burdenByMember[ME]);
  });

  it('日付の新しい順、同じ日は記録した時刻の新しい順に並べる', () => {
    const result = buildMyMonth({
      personal: [
        personal({ id: 'old', date: '2026-12-01T15:00:00.000Z' }),
        personal({ id: 'late', createdAt: '2026-12-06T09:00:00.000Z' }),
      ],
      transactions: [shared({ id: 'early', createdAt: '2026-12-06T02:00:00.000Z' })],
      userId: ME,
    });
    expect(result.entries.map((entry) => entry.id)).toEqual(['late', 'early', 'old']);
  });
});
