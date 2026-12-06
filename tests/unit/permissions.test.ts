import { describe, expect, it } from 'vitest';
import { assertCanModifyTransaction, canModifyTransaction, canTreat } from '@/lib/permissions';
import { AppError } from '@/lib/errors';

/**
 * 権限判定のテスト。
 * ふたりは対等なので、判定するのは「記録の状態」による制限だけ。
 */

const ME = 'user-me';
const PARTNER = 'user-partner';

describe('記録の変更・削除', () => {
  it('未精算・立替なしの記録は変更できる', () => {
    expect(canModifyTransaction({ settleStatus: 'open' })).toBe(true);
    expect(canModifyTransaction({ settleStatus: 'none' })).toBe(true);
  });

  it('精算済みの記録は変更できない (精算した金額と食い違うため)', () => {
    expect(canModifyTransaction({ settleStatus: 'settled' })).toBe(false);
    expect(() => assertCanModifyTransaction({ settleStatus: 'settled' })).toThrowError(AppError);
  });
});

describe('おごりにする', () => {
  const tx = { paidBy: ME, advance: 3240, settleStatus: 'open' as const };

  it('払った本人だけが、未精算の立替をおごりにできる', () => {
    expect(canTreat({ userId: ME, tx })).toBe(true);
  });

  it('立て替えてもらった側はおごりにできない', () => {
    expect(canTreat({ userId: PARTNER, tx })).toBe(false);
  });

  it('立替が無い記録・精算済みの記録はおごりにできない', () => {
    expect(canTreat({ userId: ME, tx: { ...tx, advance: 0, settleStatus: 'none' } })).toBe(false);
    expect(canTreat({ userId: ME, tx: { ...tx, settleStatus: 'settled' } })).toBe(false);
  });
});
