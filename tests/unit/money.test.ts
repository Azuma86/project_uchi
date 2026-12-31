import { describe, expect, it } from 'vitest';
import { computeShares, resolveCategoryRule, settleStatusFor } from '@/lib/money/shares';
import { burdenPercent, computeNetBalance, summarizeMonth } from '@/lib/money/balance';
import {
  annualAmount,
  dueDayKey,
  initialLastPostedMonth,
  lastPostedMonthAfterEdit,
  pendingMonths,
  unresolvedMonthBeforeEdit,
  upcomingPayments,
} from '@/lib/money/recurring';
import { addDaysToDayKey, daysInMonthKey } from '@/lib/datetime';
import type { CategoryRules, RecurringItem } from '@/lib/types';

const ME = 'user-me';
const PARTNER = 'user-partner';
const MEMBERS = [ME, PARTNER];

/** 食費はパートナー担当、家賃は自分担当、外食は折半 */
const RULES: CategoryRules = {
  food: { type: 'owner', userId: PARTNER },
  rent: { type: 'owner', userId: ME },
  dining: { type: 'split' },
};

describe('computeShares (負担額と立替)', () => {
  it('担当者が払ったら、担当者の負担で立替なし', () => {
    const result = computeShares({
      amount: 3240,
      paidBy: PARTNER,
      categoryId: 'food',
      burdenMode: 'rule',
      rules: RULES,
      memberIds: MEMBERS,
    });
    expect(result.shares).toEqual({ [PARTNER]: 3240, [ME]: 0 });
    expect(result.advance).toBe(0);
  });

  it('担当でない人が払ったら、担当者の負担で全額が立替になる', () => {
    const result = computeShares({
      amount: 3240,
      paidBy: ME,
      categoryId: 'food',
      burdenMode: 'rule',
      rules: RULES,
      memberIds: MEMBERS,
    });
    expect(result.shares).toEqual({ [ME]: 0, [PARTNER]: 3240 });
    expect(result.advance).toBe(3240);
  });

  it('折半の端数 1 円は払った人が持つ', () => {
    const result = computeShares({
      amount: 5001,
      paidBy: ME,
      categoryId: 'dining',
      burdenMode: 'rule',
      rules: RULES,
      memberIds: MEMBERS,
    });
    expect(result.shares).toEqual({ [ME]: 2501, [PARTNER]: 2500 });
    expect(result.advance).toBe(2500);
  });

  it('おごり (payer) は払った人が全額持ち、立替なし', () => {
    const result = computeShares({
      amount: 3240,
      paidBy: ME,
      categoryId: 'food',
      burdenMode: 'payer',
      rules: RULES,
      memberIds: MEMBERS,
    });
    expect(result.shares).toEqual({ [ME]: 3240, [PARTNER]: 0 });
    expect(result.advance).toBe(0);
  });

  it('相手が全額持つ (other) なら全額が立替', () => {
    const result = computeShares({
      amount: 1000,
      paidBy: ME,
      categoryId: 'rent',
      burdenMode: 'other',
      rules: RULES,
      memberIds: MEMBERS,
    });
    expect(result.shares).toEqual({ [ME]: 0, [PARTNER]: 1000 });
    expect(result.advance).toBe(1000);
  });

  it('今回だけ折半 (split) はカテゴリのルールより優先される', () => {
    const result = computeShares({
      amount: 1000,
      paidBy: PARTNER,
      categoryId: 'food',
      burdenMode: 'split',
      rules: RULES,
      memberIds: MEMBERS,
    });
    expect(result.shares).toEqual({ [PARTNER]: 500, [ME]: 500 });
    expect(result.advance).toBe(500);
  });

  it('ルール未設定のカテゴリは折半になる', () => {
    const result = computeShares({
      amount: 999,
      paidBy: PARTNER,
      categoryId: 'medical',
      burdenMode: 'rule',
      rules: RULES,
      memberIds: MEMBERS,
    });
    expect(result.shares).toEqual({ [PARTNER]: 500, [ME]: 499 });
  });

  it('パートナーが未参加なら払った人の全額負担', () => {
    const result = computeShares({
      amount: 1200,
      paidBy: ME,
      categoryId: 'food',
      burdenMode: 'rule',
      rules: RULES,
      memberIds: [ME],
    });
    expect(result.shares).toEqual({ [ME]: 1200 });
    expect(result.advance).toBe(0);
  });

  it('負担額の合計は常に金額と一致する', () => {
    for (const amount of [1, 2, 3, 999, 1001, 123457]) {
      for (const burdenMode of ['rule', 'payer', 'other', 'split'] as const) {
        const { shares } = computeShares({
          amount,
          paidBy: ME,
          categoryId: 'dining',
          burdenMode,
          rules: RULES,
          memberIds: MEMBERS,
        });
        expect(Object.values(shares).reduce((a, b) => a + b, 0)).toBe(amount);
      }
    }
  });
});

describe('resolveCategoryRule', () => {
  it('担当者がペアから抜けていたら折半として扱う', () => {
    expect(resolveCategoryRule('food', { food: { type: 'owner', userId: 'gone' } }, MEMBERS)).toEqual({
      type: 'split',
    });
  });
});

describe('settleStatusFor', () => {
  it('立替があれば open、無ければ none', () => {
    expect(settleStatusFor(1)).toBe('open');
    expect(settleStatusFor(0)).toBe('none');
  });
});

describe('computeNetBalance (立替の差し引き)', () => {
  it('お互いの立替を相殺して、差額だけを返す', () => {
    const net = computeNetBalance(
      [
        { paidBy: ME, shares: { [ME]: 0, [PARTNER]: 3240 } },
        { paidBy: PARTNER, shares: { [PARTNER]: 2501, [ME]: 2500 } },
      ],
      MEMBERS,
    );
    expect(net).toEqual({ fromUserId: PARTNER, toUserId: ME, amount: 740 });
  });

  it('逆向きでも正しく返す', () => {
    const net = computeNetBalance([{ paidBy: PARTNER, shares: { [PARTNER]: 0, [ME]: 500 } }], MEMBERS);
    expect(net).toEqual({ fromUserId: ME, toUserId: PARTNER, amount: 500 });
  });

  it('ちょうど相殺されたら null', () => {
    const net = computeNetBalance(
      [
        { paidBy: ME, shares: { [ME]: 0, [PARTNER]: 1000 } },
        { paidBy: PARTNER, shares: { [PARTNER]: 0, [ME]: 1000 } },
      ],
      MEMBERS,
    );
    expect(net).toBeNull();
  });

  it('立替の無い記録は影響しない', () => {
    expect(computeNetBalance([{ paidBy: ME, shares: { [ME]: 800, [PARTNER]: 0 } }], MEMBERS)).toBeNull();
  });

  it('ひとりのときは null', () => {
    expect(computeNetBalance([{ paidBy: ME, shares: { [ME]: 100 } }], [ME])).toBeNull();
  });
});

describe('summarizeMonth (月の集計)', () => {
  it('負担額は払った額ではなく shares で数える', () => {
    const summary = summarizeMonth(
      [
        { amount: 120000, categoryId: 'rent', shares: { [ME]: 120000, [PARTNER]: 0 } },
        { amount: 3240, categoryId: 'food', shares: { [ME]: 0, [PARTNER]: 3240 } },
        { amount: 5001, categoryId: 'dining', shares: { [ME]: 2501, [PARTNER]: 2500 } },
        { amount: 1000, categoryId: 'food', shares: { [ME]: 0, [PARTNER]: 1000 } },
      ],
      MEMBERS,
    );
    expect(summary.total).toBe(129241);
    expect(summary.count).toBe(4);
    expect(summary.burdenByMember).toEqual({ [ME]: 122501, [PARTNER]: 6740 });
    expect(summary.byCategory[0]).toEqual({ categoryId: 'rent', total: 120000, count: 1 });
    expect(summary.byCategory.find((c) => c.categoryId === 'food')).toEqual({
      categoryId: 'food',
      total: 4240,
      count: 2,
    });
  });

  it('記録が無くても各人の負担は 0 で返す', () => {
    expect(summarizeMonth([], MEMBERS).burdenByMember).toEqual({ [ME]: 0, [PARTNER]: 0 });
  });
});

describe('burdenPercent', () => {
  it('割合を整数で返し、合計 0 なら null', () => {
    expect(burdenPercent(59, 100)).toBe(59);
    expect(burdenPercent(1, 3)).toBe(33);
    expect(burdenPercent(0, 0)).toBeNull();
  });
});

describe('日付キーの計算', () => {
  it('月の日数 (うるう年を含む)', () => {
    expect(daysInMonthKey('2026-02')).toBe(28);
    expect(daysInMonthKey('2028-02')).toBe(29);
    expect(daysInMonthKey('2026-12')).toBe(31);
    expect(daysInMonthKey('2026-11')).toBe(30);
  });

  it('日付キーに日数を足すと月・年をまたげる', () => {
    expect(addDaysToDayKey('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDaysToDayKey('2026-03-01', -1)).toBe('2026-02-28');
  });
});

function item(overrides: Partial<RecurringItem>): RecurringItem {
  return {
    id: 'r1',
    familyId: 'f1',
    name: '家賃',
    categoryId: 'rent',
    paidBy: ME,
    amount: 120000,
    frequency: 'monthly',
    dayOfMonth: 27,
    month: null,
    active: true,
    lastPostedMonth: null,
    createdBy: ME,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('固定費の引き落とし日', () => {
  it('31 日指定は月末に丸める', () => {
    expect(dueDayKey(item({ dayOfMonth: 31 }), '2026-11')).toBe('2026-11-30');
    expect(dueDayKey(item({ dayOfMonth: 31 }), '2026-02')).toBe('2026-02-28');
  });

  it('毎年のものは指定の月だけ', () => {
    const tax = item({ frequency: 'yearly', month: 5, dayOfMonth: 31 });
    expect(dueDayKey(tax, '2027-05')).toBe('2027-05-31');
    expect(dueDayKey(tax, '2027-06')).toBeNull();
  });

  it('引き落とし日を過ぎていて未記録なら記録対象', () => {
    const rent = item({ lastPostedMonth: '2026-11' });
    expect(pendingMonths(rent, '2026-12-27')).toEqual(['2026-12']);
    expect(pendingMonths(rent, '2026-12-26')).toEqual([]);
  });

  it('記録済み・停止中なら対象外', () => {
    expect(pendingMonths(item({ lastPostedMonth: '2026-12' }), '2026-12-28')).toEqual([]);
    expect(pendingMonths(item({ active: false }), '2026-12-28')).toEqual([]);
  });

  it('引き落とし日のあと開かないまま年が変わっても、抜けた月が古い順に残る', () => {
    const rent = item({ dayOfMonth: 31, lastPostedMonth: '2026-10' });
    expect(pendingMonths(rent, '2027-01-02')).toEqual(['2026-11', '2026-12']);
    expect(pendingMonths(rent, '2027-01-31')).toEqual(['2026-11', '2026-12', '2027-01']);
  });

  it('一度も記録していなければ、登録した月 (JST) より前にはさかのぼらない', () => {
    // UTC では 11/30 だが、JST では 12/1 に登録
    const rent = item({ createdAt: '2026-11-30T15:00:00.000Z' });
    expect(pendingMonths(rent, '2027-01-02')).toEqual(['2026-12']);
  });

  it('さかのぼるのは 12 か月まで', () => {
    const months = pendingMonths(item({ lastPostedMonth: '2024-01' }), '2026-12-28');
    expect(months).toHaveLength(13);
    expect(months[0]).toBe('2025-12');
    expect(months.at(-1)).toBe('2026-12');
  });

  it('毎年のものは、その月だけがさかのぼる対象になる', () => {
    const tax = item({ frequency: 'yearly', month: 5, dayOfMonth: 31, lastPostedMonth: '2025-05' });
    expect(pendingMonths(tax, '2026-05-30')).toEqual([]);
    expect(pendingMonths(tax, '2026-08-01')).toEqual(['2026-05']);
  });

  it('再開・頻度の変更のあとは、過ぎた引き落とし日の分までさかのぼらない', () => {
    // 27 日払いを止めていて、12/28 に再開 → 止めていた間の 12/27 の分も作らない
    const paused = item({ active: false, lastPostedMonth: '2026-08' });
    const resumed = { ...paused, active: true };
    expect(lastPostedMonthAfterEdit(paused, resumed, '2026-12-28')).toBe('2026-12');
    // 引き落とし日の前に再開したら、今月分から記録する
    expect(lastPostedMonthAfterEdit(paused, resumed, '2026-12-20')).toBe('2026-11');

    const yearly = item({ frequency: 'yearly', month: 3, lastPostedMonth: '2026-03' });
    const monthly = item({ frequency: 'monthly', month: null });
    expect(lastPostedMonthAfterEdit(yearly, monthly, '2026-12-28')).toBe('2026-12');
    expect(lastPostedMonthAfterEdit(yearly, monthly, '2026-12-20')).toBe('2026-11');
  });

  it('先月以前の金額が入力待ちのまま、固定の金額にしたり止めたりできない', () => {
    const power = item({ amount: null, dayOfMonth: 5, lastPostedMonth: '2026-10' });
    const fixed = { ...power, amount: 8000 };
    expect(unresolvedMonthBeforeEdit(power, fixed, '2027-01-10')).toBe('2026-11');
    expect(unresolvedMonthBeforeEdit(power, { ...power, active: false }, '2027-01-10')).toBe('2026-11');
    // 今月分だけなら、新しい金額で記録してよい
    const upToDate = { ...power, lastPostedMonth: '2026-12' };
    expect(unresolvedMonthBeforeEdit(upToDate, fixed, '2027-01-10')).toBeNull();
    // 名前や日付だけの変更、金額が決まっているものは止めない
    expect(unresolvedMonthBeforeEdit(power, { ...power, dayOfMonth: 7 }, '2027-01-10')).toBeNull();
    expect(unresolvedMonthBeforeEdit(fixed, { ...fixed, active: false }, '2027-01-10')).toBeNull();
  });

  it('編集しても、記録済みの月は戻らず、日付や金額だけの変更では変わらない', () => {
    const rent = item({ lastPostedMonth: '2026-12' });
    const yearly = item({ frequency: 'yearly', month: 12 });
    expect(lastPostedMonthAfterEdit(rent, yearly, '2026-12-10')).toBe('2026-12');
    const missed = item({ lastPostedMonth: '2026-09' });
    expect(lastPostedMonthAfterEdit(missed, missed, '2026-12-28')).toBe('2026-09');
  });

  it('近いうちの引き落としは月をまたいで拾い、日付順に並ぶ', () => {
    const rent = item({ id: 'rent', dayOfMonth: 27 });
    const phone = item({ id: 'phone', dayOfMonth: 2, categoryId: 'telecom' });
    const upcoming = upcomingPayments([phone, rent], '2026-12-26', 7);
    expect(upcoming.map((u) => [u.item.id, u.dueDate])).toEqual([
      ['rent', '2026-12-27'],
      ['phone', '2027-01-02'],
    ]);
  });

  it('今日の分と記録済みの分は「近いうち」に入れない', () => {
    expect(upcomingPayments([item({})], '2026-12-27', 7)).toEqual([]);
    expect(upcomingPayments([item({ lastPostedMonth: '2026-12' })], '2026-12-20', 7)).toEqual([]);
  });

  it('年額に換算する', () => {
    expect(annualAmount(item({}))).toBe(1440000);
    expect(annualAmount(item({ frequency: 'yearly', month: 4, amount: 36000 }))).toBe(36000);
    expect(annualAmount(item({ amount: null }))).toBeNull();
  });

  it('引き落とし日を過ぎてから登録したら、選んだときだけ今月分も記録する', () => {
    const rent = item({});
    expect(initialLastPostedMonth(rent, '2026-12-28', false)).toBe('2026-12');
    expect(initialLastPostedMonth(rent, '2026-12-28', true)).toBe('2026-11');
    // 引き落とし日の前なら、今月の引き落とし日に記録される
    expect(initialLastPostedMonth(rent, '2026-12-10', false)).toBe('2026-11');
  });
});
