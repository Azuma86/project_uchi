import { beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '@/lib/firebase/admin';
import {
  createFamily,
  ensureUserProfile,
  joinFamilyByInviteCode,
  leaveFamily,
} from '@/lib/data/families';
import {
  createPersonalExpense,
  deletePersonalExpense,
  getPersonalExpense,
  listMonthPersonalExpenses,
  updatePersonalExpense,
  type PersonalExpenseInput,
} from '@/lib/data/personal-expenses';
import { listMonthTransactions } from '@/lib/data/transactions';
import { AppError } from '@/lib/errors';

/**
 * 自分だけの記録のデータ層 (Firestore エミュレータに実際に読み書きする)。
 *
 *   npm run test:integration
 *
 * 確かめたいこと:
 *   - 年月が JST で書き込み時に確定し、月の一覧で引けるか (複合インデックスのクエリ)
 *   - 持ち主の userId のコレクションにしか触れないか (他人の ID を渡しても見つからない)
 *   - ペアを抜けても残り、ふたりの記録には混ざらないか
 */

const ME = 'itest-me';
const PARTNER = 'itest-partner';

async function clearFirestore(): Promise<void> {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  const projectId = process.env.FIREBASE_PROJECT_ID;
  await fetch(`http://${host}/emulator/v1/projects/${projectId}/databases/(default)/documents`, {
    method: 'DELETE',
  });
}

function input(overrides: Partial<PersonalExpenseInput> = {}): PersonalExpenseInput {
  return { date: '2026-12-06', amount: 1650, categoryId: 'education', memo: '技術書', ...overrides };
}

beforeEach(async () => {
  await clearFirestore();
});

describe('自分だけの記録', () => {
  it('作ると JST の年月が確定し、その月の一覧に新しい順で出る', async () => {
    const older = await createPersonalExpense({ userId: ME, input: input({ date: '2026-12-01' }) });
    const newer = await createPersonalExpense({ userId: ME, input: input({ date: '2026-12-31' }) });
    await createPersonalExpense({ userId: ME, input: input({ date: '2027-01-01' }) });

    const december = await listMonthPersonalExpenses({ userId: ME, yearMonth: '2026-12' });
    expect(december.map((expense) => expense.id)).toEqual([newer, older]);
    // 12/31 (JST) は UTC では 12/30 15:00 だが、12 月に入る
    expect(december[0]).toMatchObject({ yearMonth: '2026-12', amount: 1650, categoryId: 'education' });
  });

  it('更新と削除ができる', async () => {
    const id = await createPersonalExpense({ userId: ME, input: input() });
    await updatePersonalExpense({
      userId: ME,
      expenseId: id,
      input: input({ amount: 2000, date: '2027-01-02', memo: '' }),
    });
    const updated = await getPersonalExpense({ userId: ME, expenseId: id });
    expect(updated).toMatchObject({ amount: 2000, yearMonth: '2027-01', memo: '' });

    await deletePersonalExpense({ userId: ME, expenseId: id });
    expect(await getPersonalExpense({ userId: ME, expenseId: id })).toBeNull();
  });

  it('他人の記録の ID を渡しても、読めない・変えられない・消せない', async () => {
    const id = await createPersonalExpense({ userId: ME, input: input() });

    expect(await getPersonalExpense({ userId: PARTNER, expenseId: id })).toBeNull();
    await expect(
      updatePersonalExpense({ userId: PARTNER, expenseId: id, input: input({ amount: 1 }) }),
    ).rejects.toThrowError(AppError);
    await expect(deletePersonalExpense({ userId: PARTNER, expenseId: id })).rejects.toThrowError(
      AppError,
    );
    expect(await listMonthPersonalExpenses({ userId: PARTNER, yearMonth: '2026-12' })).toEqual([]);

    // 自分の記録はそのまま
    expect((await getPersonalExpense({ userId: ME, expenseId: id }))?.amount).toBe(1650);
    // 失敗した更新で、相手の場所に空のドキュメントができていない
    const stray = await getDb().collection('users').doc(PARTNER).collection('personalExpenses').get();
    expect(stray.size).toBe(0);
  });

  it('ペアを抜けても残り、ふたりの記録には混ざらない', async () => {
    await ensureUserProfile({ userId: ME, displayName: 'たろう', email: null, photoUrl: null });
    await ensureUserProfile({ userId: PARTNER, displayName: 'はなこ', email: null, photoUrl: null });
    const { familyId, inviteCode } = await createFamily({
      userId: ME,
      displayName: 'たろう',
      photoUrl: null,
      name: 'たろうのペア',
    });
    await joinFamilyByInviteCode({ userId: PARTNER, displayName: 'はなこ', photoUrl: null, code: inviteCode });

    const id = await createPersonalExpense({ userId: PARTNER, input: input() });
    expect(await listMonthTransactions({ familyId, yearMonth: '2026-12' })).toEqual([]);

    await leaveFamily({ familyId, userId: PARTNER });
    expect((await getPersonalExpense({ userId: PARTNER, expenseId: id }))?.amount).toBe(1650);
  });
});
