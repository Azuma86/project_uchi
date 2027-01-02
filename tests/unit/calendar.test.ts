import { describe, expect, it } from 'vitest';
import { buildMoneyCalendar, calendarWeeks, dayLabels } from '@/lib/money/calendar';
import type { RecurringItem, Settlement, Transaction } from '@/lib/types';

const ME = 'user-me';
const PARTNER = 'user-partner';

/** date は JST の日付キーで渡す (保存される値と同じく、JST の 0:00 の瞬間にする) */
function tx(id: string, dayKey: string, overrides: Partial<Transaction> = {}): Transaction {
  return {
    id,
    familyId: 'f1',
    date: new Date(`${dayKey}T00:00:00+09:00`).toISOString(),
    yearMonth: dayKey.slice(0, 7),
    amount: 1000,
    categoryId: 'food',
    memo: '',
    paidBy: ME,
    burdenMode: 'rule',
    shares: { [ME]: 1000 },
    advance: 0,
    settleStatus: 'none',
    settlementId: null,
    recurringId: null,
    receiptStoragePath: null,
    comments: [],
    commentUnreadBy: [],
    createdBy: ME,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function item(overrides: Partial<RecurringItem> = {}): RecurringItem {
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
    lastPostedMonth: '2026-12',
    createdBy: ME,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function settlement(settledAt: string, amount = 4280): Settlement {
  return {
    id: `s-${settledAt}`,
    familyId: 'f1',
    fromUserId: PARTNER,
    toUserId: ME,
    amount,
    transactionIds: ['t1'],
    settledAt,
    createdBy: ME,
  };
}

function build(overrides: Partial<Parameters<typeof buildMoneyCalendar>[0]> = {}) {
  return buildMoneyCalendar({
    monthKey: '2027-01',
    todayKey: '2027-01-02',
    transactions: [],
    recurring: [],
    settlements: [],
    memberIds: [ME, PARTNER],
    ...overrides,
  });
}

/** 固定費が出ている日と、その状態 */
function planned(overrides: Partial<Parameters<typeof buildMoneyCalendar>[0]>) {
  return [...build(overrides)].flatMap(([dayKey, day]) => day.planned.map((p) => [dayKey, p.status]));
}

describe('お金のカレンダー', () => {
  it('同じ日の記録をまとめ、合計を出す', () => {
    const days = build({ transactions: [tx('a', '2027-01-05'), tx('b', '2027-01-05', { amount: 540 })] });
    expect([...days.keys()]).toEqual(['2027-01-05']);
    expect(days.get('2027-01-05')?.spending.map((t) => t.id)).toEqual(['a', 'b']);
    expect(days.get('2027-01-05')?.total).toBe(1540);
  });

  it('引き落とし日の前は「これから」、記録されたら「済み」だけになる', () => {
    expect(planned({ recurring: [item()] })).toEqual([['2027-01-27', 'upcoming']]);

    const after = build({
      todayKey: '2027-01-27',
      recurring: [item({ lastPostedMonth: '2027-01' })],
      transactions: [tx('rec_r1_2027-01', '2027-01-27', { recurringId: 'r1' })],
    });
    expect(after.get('2027-01-27')).toMatchObject({ spending: [], planned: [] });
    expect(after.get('2027-01-27')?.posted).toHaveLength(1);
  });

  it('31 日払いは月末に丸め、土日でもずらさない', () => {
    const recurring = [item({ dayOfMonth: 31 })];
    // 2027-02-28 は日曜
    expect(planned({ monthKey: '2027-02', recurring })).toEqual([['2027-02-28', 'upcoming']]);
    expect(planned({ monthKey: '2028-02', recurring })).toEqual([['2028-02-29', 'upcoming']]);
  });

  it('毎年の固定費は、その月にだけ出る', () => {
    const recurring = [item({ frequency: 'yearly', month: 4, dayOfMonth: 10 })];
    expect(planned({ monthKey: '2027-03', recurring })).toEqual([]);
    expect(planned({ monthKey: '2027-04', recurring })).toEqual([['2027-04-10', 'upcoming']]);
  });

  it('停止中の固定費は「これから」に出ないが、停止前の記録は出る', () => {
    const days = build({
      recurring: [item({ active: false })],
      transactions: [tx('rec_r1_2027-01', '2027-01-01', { recurringId: 'r1' })],
    });
    expect([...days.keys()]).toEqual(['2027-01-01']);
    expect(days.get('2027-01-01')?.posted).toHaveLength(1);
  });

  it('「なし」にした月と、記録を削除した月には出ない', () => {
    const recurring = [item({ amount: null, lastPostedMonth: '2027-01' })];
    expect(planned({ recurring })).toEqual([]);
    expect(planned({ recurring, monthKey: '2026-12' })).toEqual([]);
  });

  it('金額の入力待ちは引き落とし日に出て、入力すると入力した日付の記録になる', () => {
    const waiting = item({ amount: null, dayOfMonth: 10, lastPostedMonth: '2026-11' });
    expect(planned({ monthKey: '2026-12', recurring: [waiting] })).toEqual([['2026-12-10', 'awaitingAmount']]);

    const entered = { ...waiting, lastPostedMonth: '2026-12' };
    expect(planned({ monthKey: '2026-12', recurring: [entered] })).toEqual([]);
    const days = build({
      recurring: [entered],
      transactions: [tx('rec_r1_2026-12', '2027-01-02', { recurringId: 'r1' })],
    });
    expect(days.get('2027-01-02')?.posted).toHaveLength(1);
  });

  it('引き落とし日が今日なら、もう「これから」ではなく入力待ち', () => {
    const recurring = [item({ amount: null, dayOfMonth: 2 })];
    expect(planned({ recurring })).toEqual([['2027-01-02', 'awaitingAmount']]);
  });

  it('金額が決まっていて、まだ自動で記録されていないだけのものは、入力待ちにしない', () => {
    expect(planned({ recurring: [item({ dayOfMonth: 1 })] })).toEqual([]);
  });

  it('払う人がペアから抜けた固定費は自動で記録されないので、入力待ちにする', () => {
    const recurring = [item({ dayOfMonth: 1, paidBy: 'user-left' })];
    expect(planned({ recurring })).toEqual([['2027-01-01', 'awaitingAmount']]);
  });

  it('精算は JST の日付に出す', () => {
    // 2027-01-31 23:30 JST
    const days = build({ settlements: [settlement('2027-01-31T14:30:00.000Z')] });
    expect([...days.keys()]).toEqual(['2027-01-31']);
    // UTC 15:00 は JST では翌日の 0:00
    expect([...build({ settlements: [settlement('2027-01-30T15:00:00.000Z')] }).keys()]).toEqual(['2027-01-31']);
  });

  it('合計に、これからの引き落としと精算額を含めない', () => {
    const days = build({
      transactions: [
        tx('a', '2027-01-27', { amount: 800 }),
        tx('b', '2027-01-27', { amount: 200, recurringId: 'r2' }),
      ],
      recurring: [item()],
      settlements: [settlement('2027-01-27T03:00:00.000Z')],
    });
    const day = days.get('2027-01-27');
    expect(day?.planned).toHaveLength(1);
    expect(day?.settlements).toHaveLength(1);
    expect(day?.total).toBe(1000);
  });
});

describe('dayLabels (マス目のラベル)', () => {
  const labelsOf = (overrides: Partial<Parameters<typeof buildMoneyCalendar>[0]>, dayKey = '2027-01-05') => {
    const { labels, hidden } = dayLabels(build(overrides).get(dayKey)!);
    return { texts: labels.map((l) => l.text), hidden };
  };

  it('支出はカテゴリごとにまとめ、金額の大きい順に短い名前で出す', () => {
    const transactions = [
      tx('a', '2027-01-05', { amount: 700 }),
      tx('b', '2027-01-05', { amount: 1000, categoryId: 'dining' }),
      tx('c', '2027-01-05', { amount: 600 }),
    ];
    expect(labelsOf({ transactions })).toEqual({ texts: ['食費', '外食'], hidden: 0 });
  });

  it('長い名前は区切りの前までにし、短い名前や区切りの無い名前はそのまま出す', () => {
    const names = ['スマホ・光回線', '水・電気', 'Netflix'];
    const recurring = names.map((name, i) => item({ id: `r${i}`, name, dayOfMonth: 5 }));
    expect(labelsOf({ recurring }).texts).toEqual(['スマホ', '水・電気', 'Netflix']);
  });

  it('切ると何か分からなくなる名前は切らない', () => {
    const names = ['車・保険料', '2027年 車検'];
    const recurring = names.map((name, i) => item({ id: `r${i}`, name, dayOfMonth: 5 }));
    expect(labelsOf({ recurring }).texts).toEqual(names);
  });

  it('固定費は名前で出す', () => {
    const transactions = [tx('a', '2027-01-27', { recurringId: 'r2', categoryId: 'utilities', memo: '電気代' })];
    expect(labelsOf({ transactions, recurring: [item()] }, '2027-01-27').texts).toEqual(['電気代', '家賃']);
  });

  it('入りきらないときも、どの種類も 1 つは残し、残りは数で出す', () => {
    const transactions = [
      tx('a', '2027-01-05', { amount: 4000, categoryId: 'food' }),
      tx('b', '2027-01-05', { amount: 3000, categoryId: 'daily' }),
      tx('c', '2027-01-05', { amount: 2000, categoryId: 'dining' }),
      tx('d', '2027-01-05', { recurringId: 'r2', categoryId: 'utilities', memo: '電気代' }),
    ];
    expect(
      labelsOf({
        transactions,
        recurring: [item({ dayOfMonth: 5 })],
        settlements: [settlement('2027-01-05T03:00:00.000Z')],
      }),
    ).toEqual({ texts: ['食費', '電気代', '家賃', '精算'], hidden: 2 });
  });
});

describe('calendarWeeks', () => {
  it('日曜始まりで、前後の月だけの週は出さない', () => {
    // 2027-01-01 は金曜、1/31 は日曜 → 6 週
    const january = calendarWeeks('2027-01');
    expect(january).toHaveLength(6);
    expect(january[0]![0]).toMatchObject({ dayKey: '2026-12-27', weekday: 0, inCurrentMonth: false });
    // 2026-02-01 は日曜で 28 日まで → ちょうど 4 週
    const february = calendarWeeks('2026-02');
    expect(february).toHaveLength(4);
    expect(february.flat().every((cell) => cell.inCurrentMonth)).toBe(true);
  });
});
