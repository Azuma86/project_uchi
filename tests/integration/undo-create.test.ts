import { beforeEach, describe, expect, it } from 'vitest';
import { createPersonalExpense, getPersonalExpense } from '@/lib/data/personal-expenses';
import { createRecurring, getRecurring, recordRecurringMonth } from '@/lib/data/recurring';
import { settleOpenTransactions } from '@/lib/data/settlements';
import { createTransaction, getTransaction } from '@/lib/data/transactions';
import { undoCreatePersonalExpense, undoCreateTransaction } from '@/lib/data/undo-create';
import { pendingMonths } from '@/lib/money/recurring';
import { UNDO_CREATE_WINDOW_MS } from '@/lib/permissions';
import { context, ME, PARTNER, resetPair, txInput } from './helpers';

/** 「記録しました」の「取り消す」の統合テスト (npm run test:integration) */

let familyId = '';
beforeEach(async () => {
  familyId = await resetPair();
});

const create = (userId = ME) =>
  createTransaction({ familyId, userId, input: txInput(), context });
const get = async (transactionId: string) => (await getTransaction({ familyId, transactionId }))!;
const later = (ms: number) => new Date(Date.now() + ms);

describe('記録の取り消し', () => {
  const undo = (transactionId: string, userId = ME, now?: Date) =>
    undoCreateTransaction({ familyId, transactionId, userId, now });

  it('自分が記録したばかりのものを消す', async () => {
    const id = await create();
    await undo(id);
    expect(await getTransaction({ familyId, transactionId: id })).toBeNull();
    // 2 回押しても、別の記録は消えない
    await expect(undo(id)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('相手の記録・時間がたった記録・精算済みの記録は取り消せない', async () => {
    const theirs = await create(PARTNER);
    await expect(undo(theirs)).rejects.toMatchObject({ code: 'forbidden' });

    const mine = await create();
    await expect(undo(mine, ME, later(UNDO_CREATE_WINDOW_MS + 60_000))).rejects.toMatchObject({
      code: 'conflict',
    });

    await settleOpenTransactions({ familyId, userId: ME, memberIds: [ME, PARTNER] });
    await expect(undo(mine)).rejects.toMatchObject({ code: 'conflict' });
    expect(await get(mine)).toMatchObject({ settleStatus: 'settled' });
  });

  it('固定費の金額の入力を取り消すと、その月の入力の依頼が戻る', async () => {
    const recurringId = await createRecurring({
      familyId,
      userId: ME,
      input: {
        name: '電気代',
        categoryId: 'utilities',
        paidBy: ME,
        amount: null,
        frequency: 'monthly',
        dayOfMonth: 5,
        month: null,
      },
      memberIds: [ME, PARTNER],
      todayKey: '2026-11-01',
      postThisMonth: false,
    });
    const record = (month: string) =>
      recordRecurringMonth({
        familyId,
        userId: ME,
        recurringId,
        month,
        todayKey: '2026-12-10',
        input: txInput({ categoryId: 'utilities' }),
        context,
      });
    const pending = async () =>
      pendingMonths((await getRecurring({ familyId, recurringId }))!, '2026-12-10');

    const november = await record('2026-11');
    expect(await pending()).toEqual(['2026-12']);
    await undo(november);
    expect(await pending()).toEqual(['2026-11', '2026-12']);

    // 入れ直せる。次の月まで記録が進んでいたら、間の月だけは戻せない
    expect(await record('2026-11')).toBe(november);
    await record('2026-12');
    await expect(undo(november)).rejects.toMatchObject({ code: 'conflict' });
    expect(await pending()).toEqual([]);
  });

  it('自分だけの記録も取り消せる。時間がたったものは取り消せない', async () => {
    const expense = { date: '2026-12-10', amount: 800, categoryId: 'hobby' as const, memo: '' };
    const id = await createPersonalExpense({ userId: ME, input: expense });
    await expect(
      undoCreatePersonalExpense({
        userId: ME,
        expenseId: id,
        now: later(UNDO_CREATE_WINDOW_MS + 60_000),
      }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await undoCreatePersonalExpense({ userId: ME, expenseId: id });
    expect(await getPersonalExpense({ userId: ME, expenseId: id })).toBeNull();
  });
});
