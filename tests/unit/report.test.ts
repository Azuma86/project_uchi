import { describe, expect, it } from 'vitest';
import {
  annualFixedCosts,
  averageOfRecordedMonths,
  compareCategories,
  monthlyTrend,
} from '@/lib/money/report';
import type { CategoryId, RecurringItem } from '@/lib/types';

const ME = 'user-me';
const PARTNER = 'user-partner';
const MEMBERS = [ME, PARTNER];

function tx(yearMonth: string, amount: number, categoryId: CategoryId, shares: Record<string, number>) {
  return { yearMonth, amount, categoryId, shares };
}

describe('monthlyTrend (月ごとの推移)', () => {
  it('月の順に並べ、記録の無い月も 0 で返す', () => {
    const points = monthlyTrend(
      [
        tx('2026-12', 3000, 'food', { [ME]: 0, [PARTNER]: 3000 }),
        tx('2026-10', 1000, 'rent', { [ME]: 1000, [PARTNER]: 0 }),
        tx('2026-12', 2000, 'dining', { [ME]: 1000, [PARTNER]: 1000 }),
      ],
      ['2026-10', '2026-11', '2026-12'],
      MEMBERS,
    );
    expect(points).toEqual([
      { monthKey: '2026-10', total: 1000, count: 1, burdenByMember: { [ME]: 1000, [PARTNER]: 0 } },
      { monthKey: '2026-11', total: 0, count: 0, burdenByMember: { [ME]: 0, [PARTNER]: 0 } },
      { monthKey: '2026-12', total: 5000, count: 2, burdenByMember: { [ME]: 1000, [PARTNER]: 4000 } },
    ]);
  });

  it('期間の外の月の記録は入れない', () => {
    const points = monthlyTrend([tx('2026-09', 500, 'food', { [ME]: 500 })], ['2026-10'], MEMBERS);
    expect(points[0]?.total).toBe(0);
  });
});

describe('averageOfRecordedMonths (月の平均)', () => {
  it('記録の無い月は数えない', () => {
    expect(
      averageOfRecordedMonths([
        { total: 0, count: 0 },
        { total: 1000, count: 1 },
        { total: 2001, count: 3 },
      ]),
    ).toEqual({ average: 1501, months: 2 });
  });

  it('記録のある月が無ければ null', () => {
    expect(averageOfRecordedMonths([{ total: 0, count: 0 }])).toBeNull();
    expect(averageOfRecordedMonths([])).toBeNull();
  });
});

describe('compareCategories (カテゴリ別の前月比)', () => {
  it('どちらかの月にあるカテゴリを、今月の多い順・前月の多い順に並べる', () => {
    const rows = compareCategories(
      [
        { categoryId: 'food', amount: 3000 },
        { categoryId: 'food', amount: 1000 },
        { categoryId: 'rent', amount: 80000 },
      ],
      [
        { categoryId: 'food', amount: 5000 },
        { categoryId: 'utilities', amount: 9000 },
        { categoryId: 'dining', amount: 2000 },
      ],
    );
    expect(rows).toEqual([
      { categoryId: 'rent', total: 80000, previousTotal: 0, diff: 80000 },
      { categoryId: 'food', total: 4000, previousTotal: 5000, diff: -1000 },
      { categoryId: 'utilities', total: 0, previousTotal: 9000, diff: -9000 },
      { categoryId: 'dining', total: 0, previousTotal: 2000, diff: -2000 },
    ]);
  });

  it('両方の月に記録が無ければ空', () => {
    expect(compareCategories([], [])).toEqual([]);
  });
});

describe('annualFixedCosts (年間の固定費の見込み)', () => {
  type Item = Pick<RecurringItem, 'id' | 'amount' | 'frequency' | 'active'>;
  const rent: Item = { id: 'rent', amount: 80000, frequency: 'monthly', active: true };
  const insurance: Item = { id: 'ins', amount: 30000, frequency: 'yearly', active: true };
  const electricity: Item = { id: 'elec', amount: null, frequency: 'monthly', active: true };
  const carTax: Item = { id: 'car', amount: null, frequency: 'yearly', active: true };
  const water: Item = { id: 'water', amount: null, frequency: 'monthly', active: true };
  const stopped: Item = { id: 'old', amount: 1000, frequency: 'monthly', active: false };

  it('金額の決まっているものは登録した金額、毎回入力するものは記録の平均から見積もる', () => {
    const result = annualFixedCosts(
      [rent, insurance, electricity, carTax, water, stopped],
      [
        { recurringId: 'elec', amount: 6000 },
        { recurringId: 'elec', amount: 9001 },
        { recurringId: 'car', amount: 34500 },
        { recurringId: null, amount: 99999 },
        { recurringId: 'rent', amount: 80000 },
      ],
    );
    expect(result.rows.map((row) => [row.item.id, row.annual, row.estimated])).toEqual([
      ['rent', 960000, false],
      ['elec', 90006, true],
      ['car', 34500, true],
      ['ins', 30000, false],
      ['water', null, false],
    ]);
    expect(result.total).toBe(960000 + 90006 + 34500 + 30000);
    expect(result.unknownCount).toBe(1);
  });

  it('止めている固定費は含めない', () => {
    const result = annualFixedCosts([stopped], []);
    expect(result).toEqual({ rows: [], total: 0, unknownCount: 0 });
  });
});
