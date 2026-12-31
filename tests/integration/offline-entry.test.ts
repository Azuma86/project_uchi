import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createPersonalExpense,
  getPersonalExpense,
  listMonthPersonalExpenses,
} from '@/lib/data/personal-expenses';
import { createTransaction, getTransaction, listMonthTransactions } from '@/lib/data/transactions';
import { context, ME, PARTNER, resetPair, txInput } from './helpers';

/** 圏外で預かった記録の送信の統合テスト (npm run test:integration) */

let familyId = '';
beforeEach(async () => {
  familyId = await resetPair();
});

const send = (id: string, userId = ME, amount = 3240) =>
  createTransaction({ familyId, userId, id, input: txInput({ amount }), context });
const all = () => listMonthTransactions({ familyId, yearMonth: '2026-12' });

describe('同じ記録の送り直し', () => {
  it('ふたりの支出を何度送っても、同時に送っても 1 件のまま', async () => {
    const id = randomUUID();
    await Promise.all([send(id), send(id)]);
    expect(await send(id)).toBe(id);
    expect(await all()).toHaveLength(1);

    // 別の記録は、内容が同じでも 2 件になる
    await send(randomUUID());
    expect(await all()).toHaveLength(2);
  });

  it('ほかの人の記録と ID がぶつかったら、届いたことにせず断る', async () => {
    const id = randomUUID();
    await send(id, PARTNER, 500);
    await expect(send(id, ME)).rejects.toMatchObject({ code: 'conflict' });
    expect(await getTransaction({ familyId, transactionId: id })).toMatchObject({
      amount: 500,
      createdBy: PARTNER,
    });
  });

  it('自分だけの記録も 1 件のまま。相手と同じ ID でも混ざらない', async () => {
    const id = randomUUID();
    const input = { date: '2026-12-10', amount: 800, categoryId: 'food' as const, memo: '' };
    await createPersonalExpense({ userId: ME, id, input });
    await createPersonalExpense({ userId: ME, id, input });
    await createPersonalExpense({ userId: PARTNER, id, input: { ...input, amount: 100 } });
    expect(await listMonthPersonalExpenses({ userId: ME, yearMonth: '2026-12' })).toHaveLength(1);
    expect(await getPersonalExpense({ userId: ME, expenseId: id })).toMatchObject({ amount: 800 });
  });
});
