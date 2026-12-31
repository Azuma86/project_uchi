import { describe, expect, it } from 'vitest';
import {
  amountEntryFrom,
  EMPTY_AMOUNT,
  formatAmountExpression,
  pressAmountKey,
  totalOf,
  type AmountEntry,
  type AmountKey,
} from '@/lib/money/amount-entry';

function press(keys: string, from: AmountEntry = EMPTY_AMOUNT): AmountEntry {
  return keys
    .split(' ')
    .reduce((entry, key) => pressAmountKey(entry, key as AmountKey), from);
}

describe('テンキーの入力', () => {
  it('数字を続けて押すと 1 つの金額になり、式は出ない', () => {
    const entry = press('1 2 8 0');
    expect(totalOf(entry)).toBe(1280);
    expect(formatAmountExpression(entry)).toBeNull();
  });

  it('先頭の 0 は入らない', () => {
    expect(press('0 00 5 00')).toEqual(['500']);
  });

  it('「＋」で足していき、合計と式が出る', () => {
    const entry = press('1 2 8 0 + 5 4 0');
    expect(totalOf(entry)).toBe(1820);
    expect(formatAmountExpression(entry)).toBe('1,280 + 540');
  });

  it('「＋」の連打・最初の「＋」・末尾の「＋」で壊れない', () => {
    expect(press('+ +')).toEqual(EMPTY_AMOUNT);
    const entry = press('5 00 + + +');
    expect(entry).toEqual(['500', '']);
    expect(totalOf(entry)).toBe(500);
    expect(formatAmountExpression(entry)).toBe('500 +');
  });

  it('1 文字消すは「＋」も消せて、前の数に戻る', () => {
    const entry = press('5 00 + 3 back');
    expect(entry).toEqual(['500', '']);
    expect(press('back', entry)).toEqual(['500']);
    expect(press('back back', entry)).toEqual(['50']);
    expect(press('back')).toEqual(EMPTY_AMOUNT);
  });

  it('合計が 1,000 万円を超える入力は受け付けない', () => {
    expect(totalOf(press('1 00 00 00 0'))).toBe(10_000_000);
    expect(press('1 00 00 00 0 0')).toEqual(['10000000']);
    expect(totalOf(press('9 9 9 9 9 9 9 + 5'))).toBe(9_999_999);
  });

  it('編集のときは今の金額から始まる', () => {
    expect(amountEntryFrom(3240)).toEqual(['3240']);
    expect(amountEntryFrom(null)).toEqual(EMPTY_AMOUNT);
  });

  it('たくさん足したときは、新しい方の数だけを式に出す', () => {
    expect(formatAmountExpression(press('1 + 2 + 3 + 4 + 5'))).toBe('… + 2 + 3 + 4 + 5');
  });
});
