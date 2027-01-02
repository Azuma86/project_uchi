import { beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '@/lib/firebase/admin';
import {
  createFamily,
  ensureUserProfile,
  getFamily,
  joinFamilyByInviteCode,
  leaveFamily,
  listMembers,
  regenerateInviteCode,
  updateCategorySettings,
} from '@/lib/data/families';
import {
  changeTransactionBurden,
  createTransaction,
  deleteTransaction,
  getTransaction,
  listMonthTransactions,
  listOpenTransactions,
  listTransactionsForMonths,
  updateTransaction,
  type ShareContext,
  type TransactionInput,
} from '@/lib/data/transactions';
import {
  createRecurring,
  getRecurring,
  listRecurring,
  postDueRecurring,
  recordRecurringMonth,
  skipRecurringMonth,
  updateRecurring,
} from '@/lib/data/recurring';
import { pendingMonths } from '@/lib/money/recurring';
import {
  listMonthSettlements,
  listSettlements,
  settleOpenTransactions,
  undoSettlement,
} from '@/lib/data/settlements';
import { jstDayKey } from '@/lib/datetime';
import { AppError } from '@/lib/errors';
import { DEFAULT_VISIBLE_CATEGORY_IDS, type CategoryRules } from '@/lib/types';

/**
 * データ層の統合テスト (Firestore エミュレータに実際に読み書きする)。
 *
 *   npm run test:integration
 *
 * ここで確認したいのは、Security Rules や純粋関数のテストでは表現できない部分:
 *   - 「ペアは 2 人まで」がトランザクションで守られるか
 *   - 書き込み時に負担額・立替額・年月が正しく確定するか
 *   - 精算と取り消しで、記録の状態が正しく行き来するか
 *   - 固定費の自動記録が二重にならないか
 */

const ME = 'itest-me';
const PARTNER = 'itest-partner';
const THIRD = 'itest-third';

async function clearFirestore(): Promise<void> {
  // エミュレータのデータ全削除エンドポイント
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  const projectId = process.env.FIREBASE_PROJECT_ID;
  await fetch(`http://${host}/emulator/v1/projects/${projectId}/databases/(default)/documents`, {
    method: 'DELETE',
  });
}

async function setupPair() {
  await ensureUserProfile({ userId: ME, displayName: 'たろう', email: null, photoUrl: null });
  await ensureUserProfile({ userId: PARTNER, displayName: 'はなこ', email: null, photoUrl: null });
  await ensureUserProfile({ userId: THIRD, displayName: 'じろう', email: null, photoUrl: null });

  const { familyId, inviteCode } = await createFamily({
    userId: ME,
    displayName: 'たろう',
    photoUrl: null,
    name: 'たろうのペア',
  });
  await joinFamilyByInviteCode({
    userId: PARTNER,
    displayName: 'はなこ',
    photoUrl: null,
    code: inviteCode,
  });

  // 家賃は自分、食費はパートナー、外食は折半
  const rules: CategoryRules = {
    rent: { type: 'owner', userId: ME },
    food: { type: 'owner', userId: PARTNER },
    dining: { type: 'split' },
  };
  await updateCategorySettings({
    familyId,
    userId: ME,
    rules,
    visibleCategoryIds: [...DEFAULT_VISIBLE_CATEGORY_IDS],
  });
  const context: ShareContext = { rules, memberIds: [ME, PARTNER] };

  return { familyId, inviteCode, context };
}

function input(overrides: Partial<TransactionInput> = {}): TransactionInput {
  return {
    date: '2026-12-06',
    amount: 3240,
    categoryId: 'food',
    memo: 'ライフ',
    paidBy: ME,
    burdenMode: 'rule',
    receiptStoragePath: null,
    ...overrides,
  };
}

beforeEach(async () => {
  await clearFirestore();
});

describe('ペアの作成と参加', () => {
  it('作った人は 1 色目、参加した人は 2 色目になる', async () => {
    const { familyId } = await setupPair();
    const members = await listMembers(familyId);
    expect(members.find((m) => m.userId === ME)?.color).toBe('blue');
    expect(members.find((m) => m.userId === PARTNER)?.color).toBe('coral');
  });

  it('memberCount と users.familyIds が揃う', async () => {
    const { familyId } = await setupPair();
    const family = await getFamily(familyId);
    expect(family?.memberCount).toBe(2);
    const snap = await getDb().collection('users').doc(PARTNER).get();
    expect(snap.data()?.familyIds).toContain(familyId);
  });

  it('3 人目は招待コードがあっても参加できない', async () => {
    const { inviteCode } = await setupPair();
    await expect(
      joinFamilyByInviteCode({ userId: THIRD, displayName: 'じろう', photoUrl: null, code: inviteCode }),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it('同じペアに二重参加できない', async () => {
    const { inviteCode } = await setupPair();
    await expect(
      joinFamilyByInviteCode({ userId: PARTNER, displayName: 'はなこ', photoUrl: null, code: inviteCode }),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it('存在しない招待コードでは参加できない', async () => {
    await setupPair();
    await expect(
      joinFamilyByInviteCode({ userId: THIRD, displayName: 'じろう', photoUrl: null, code: 'NOTACODE12' }),
    ).rejects.toThrowError(AppError);
  });

  it('ひとりが抜けたあとは、発行し直した招待コードで新しく参加でき、空いた色が割り当てられる', async () => {
    const { familyId, inviteCode } = await setupPair();
    await leaveFamily({ familyId, userId: PARTNER });
    expect((await getFamily(familyId))?.memberCount).toBe(1);

    const { code } = await regenerateInviteCode({ familyId, userId: ME });
    // 古いコードは使えない
    await expect(
      joinFamilyByInviteCode({ userId: THIRD, displayName: 'じろう', photoUrl: null, code: inviteCode }),
    ).rejects.toThrowError(AppError);

    await joinFamilyByInviteCode({ userId: THIRD, displayName: 'じろう', photoUrl: null, code });
    const third = (await listMembers(familyId)).find((m) => m.userId === THIRD);
    expect(third?.color).toBe('coral');
  });

  it('担当ルールを保存して読み直せる', async () => {
    const { familyId } = await setupPair();
    const family = await getFamily(familyId);
    expect(family?.categoryRules.rent).toEqual({ type: 'owner', userId: ME });
    expect(family?.categoryRules.dining).toEqual({ type: 'split' });
  });

  it('表示するカテゴリを選ぶ前のペアには、最初の 12 個が出る', async () => {
    await ensureUserProfile({ userId: THIRD, displayName: 'じろう', email: null, photoUrl: null });
    const { familyId } = await createFamily({
      userId: THIRD,
      displayName: 'じろう',
      photoUrl: null,
      name: 'じろうのペア',
    });
    const family = await getFamily(familyId);
    expect(family?.visibleCategoryIds).toEqual(DEFAULT_VISIBLE_CATEGORY_IDS);
  });

  it('表示するカテゴリを保存すると、並べ直し「その他」を足して読み直せる', async () => {
    const { familyId, context } = await setupPair();
    await updateCategorySettings({
      familyId,
      userId: ME,
      rules: context.rules,
      visibleCategoryIds: ['travel', 'food'],
    });
    const family = await getFamily(familyId);
    expect(family?.visibleCategoryIds).toEqual(['food', 'travel', 'other']);
    // 担当ルールも同じ保存で消えない
    expect(family?.categoryRules.rent).toEqual({ type: 'owner', userId: ME });
  });
});

describe('支出の記録', () => {
  it('担当でない人が払ったら、書き込み時に立替が確定する', async () => {
    const { familyId, context } = await setupPair();
    const id = await createTransaction({ familyId, userId: ME, input: input(), context });

    const tx = await getTransaction({ familyId, transactionId: id });
    expect(tx?.shares).toEqual({ [ME]: 0, [PARTNER]: 3240 });
    expect(tx?.advance).toBe(3240);
    expect(tx?.settleStatus).toBe('open');
    expect(tx?.yearMonth).toBe('2026-12');
  });

  it('担当者が払ったら立替は無く、未精算の一覧にも出ない', async () => {
    const { familyId, context } = await setupPair();
    await createTransaction({ familyId, userId: ME, input: input({ categoryId: 'rent', amount: 120000 }), context });
    expect(await listOpenTransactions(familyId)).toHaveLength(0);
  });

  it('月末の記録は JST の月に入る (UTC では前日でも)', async () => {
    const { familyId, context } = await setupPair();
    await createTransaction({ familyId, userId: ME, input: input({ date: '2027-01-01' }), context });
    expect(await listMonthTransactions({ familyId, yearMonth: '2027-01' })).toHaveLength(1);
    expect(await listMonthTransactions({ familyId, yearMonth: '2026-12' })).toHaveLength(0);
  });

  it('レポート用に、複数の月の記録を 1 回で読める (JST の月で分かれる)', async () => {
    const { familyId, context } = await setupPair();
    await createTransaction({ familyId, userId: ME, input: input({ date: '2026-10-31' }), context });
    await createTransaction({ familyId, userId: ME, input: input({ date: '2026-11-15' }), context });
    await createTransaction({ familyId, userId: ME, input: input({ date: '2026-12-01' }), context });
    await createTransaction({ familyId, userId: ME, input: input({ date: '2027-01-01' }), context });

    const list = await listTransactionsForMonths({ familyId, yearMonths: ['2026-11', '2026-12', '2026-12'] });
    expect(list.map((tx) => tx.yearMonth)).toEqual(['2026-12', '2026-11']);
    expect(await listTransactionsForMonths({ familyId, yearMonths: [] })).toEqual([]);
  });

  it('ペアの外の人を「払った人」にできない', async () => {
    const { familyId, context } = await setupPair();
    await expect(
      createTransaction({ familyId, userId: ME, input: input({ paidBy: THIRD }), context }),
    ).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('担当ルールをあとで変えても、過去の記録の負担は変わらない', async () => {
    const { familyId, context } = await setupPair();
    const id = await createTransaction({ familyId, userId: ME, input: input(), context });
    await updateCategorySettings({
      familyId,
      userId: ME,
      rules: { ...context.rules, food: { type: 'owner', userId: ME } },
      visibleCategoryIds: [...DEFAULT_VISIBLE_CATEGORY_IDS],
    });
    const tx = await getTransaction({ familyId, transactionId: id });
    expect(tx?.shares[PARTNER]).toBe(3240);
  });

  it('編集すると負担額を計算し直す', async () => {
    const { familyId, context } = await setupPair();
    const id = await createTransaction({ familyId, userId: ME, input: input(), context });
    await updateTransaction({
      familyId,
      transactionId: id,
      userId: ME,
      input: input({ categoryId: 'dining', amount: 5001 }),
      context,
    });
    const tx = await getTransaction({ familyId, transactionId: id });
    expect(tx?.shares).toEqual({ [ME]: 2501, [PARTNER]: 2500 });
    expect(tx?.advance).toBe(2500);
  });

  it('おごりにすると立替がなくなる', async () => {
    const { familyId, context } = await setupPair();
    const id = await createTransaction({ familyId, userId: ME, input: input(), context });
    const updated = await changeTransactionBurden({
      familyId,
      transactionId: id,
      burdenMode: 'payer',
      context,
    });
    expect(updated.advance).toBe(0);
    expect(updated.settleStatus).toBe('none');
    expect(await listOpenTransactions(familyId)).toHaveLength(0);
  });
});

describe('精算', () => {
  it('お互いの立替を差し引きして精算し、記録を精算済みにする', async () => {
    const { familyId, context } = await setupPair();
    // 自分がパートナーの食費 3,240 円を立て替え
    await createTransaction({ familyId, userId: ME, input: input(), context });
    // パートナーが外食 5,001 円を払った (自分の分 2,500 円を立て替え)
    await createTransaction({
      familyId,
      userId: PARTNER,
      input: input({ paidBy: PARTNER, categoryId: 'dining', amount: 5001 }),
      context,
    });

    const settlement = await settleOpenTransactions({ familyId, userId: ME, memberIds: [ME, PARTNER] });
    expect(settlement).toMatchObject({ fromUserId: PARTNER, toUserId: ME, amount: 740 });
    expect(settlement.transactionIds).toHaveLength(2);

    expect(await listOpenTransactions(familyId)).toHaveLength(0);
    const all = await listMonthTransactions({ familyId, yearMonth: '2026-12' });
    expect(all.every((tx) => tx.settleStatus === 'settled' && tx.settlementId === settlement.id)).toBe(true);
    expect(await listSettlements(familyId)).toHaveLength(1);
  });

  it('精算する立替が無ければ精算できない', async () => {
    const { familyId } = await setupPair();
    await expect(
      settleOpenTransactions({ familyId, userId: ME, memberIds: [ME, PARTNER] }),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it('精算済みの記録は編集・削除・おごりにできない', async () => {
    const { familyId, context } = await setupPair();
    const id = await createTransaction({ familyId, userId: ME, input: input(), context });
    await settleOpenTransactions({ familyId, userId: ME, memberIds: [ME, PARTNER] });

    await expect(
      updateTransaction({ familyId, transactionId: id, userId: ME, input: input({ amount: 1 }), context }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await expect(deleteTransaction({ familyId, transactionId: id })).rejects.toMatchObject({
      code: 'conflict',
    });
    await expect(
      changeTransactionBurden({ familyId, transactionId: id, burdenMode: 'payer', context }),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it('精算を取り消すと未精算に戻り、編集できるようになる', async () => {
    const { familyId, context } = await setupPair();
    const id = await createTransaction({ familyId, userId: ME, input: input(), context });
    const settlement = await settleOpenTransactions({ familyId, userId: ME, memberIds: [ME, PARTNER] });

    await undoSettlement({ familyId, settlementId: settlement.id, userId: PARTNER });

    const tx = await getTransaction({ familyId, transactionId: id });
    expect(tx?.settleStatus).toBe('open');
    expect(tx?.settlementId).toBeNull();
    expect(await listSettlements(familyId)).toHaveLength(0);
    await deleteTransaction({ familyId, transactionId: id });
    expect(await getTransaction({ familyId, transactionId: id })).toBeNull();
  });
});

describe('精算の月別の取得', () => {
  it('JST の月の初めから終わりまでを、古い順に返す', async () => {
    const { familyId } = await setupPair();
    const col = getDb().collection(`families/${familyId}/settlements`);
    const base = { fromUserId: PARTNER, toUserId: ME, amount: 100, transactionIds: [], createdBy: ME };
    await Promise.all([
      col.doc('before').set({ ...base, settledAt: new Date('2026-12-31T23:59:59.999+09:00') }),
      col.doc('last').set({ ...base, settledAt: new Date('2027-01-31T23:59:59.999+09:00') }),
      col.doc('first').set({ ...base, settledAt: new Date('2027-01-01T00:00:00+09:00') }),
      col.doc('after').set({ ...base, settledAt: new Date('2027-02-01T00:00:00+09:00') }),
    ]);

    const result = await listMonthSettlements({ familyId, yearMonth: '2027-01' });
    expect(result.map((s) => s.id)).toEqual(['first', 'last']);
  });

  it('取り消した精算は返さない', async () => {
    const { familyId, context } = await setupPair();
    await createTransaction({ familyId, userId: ME, input: input(), context });
    const settlement = await settleOpenTransactions({ familyId, userId: ME, memberIds: [ME, PARTNER] });
    const yearMonth = jstDayKey(settlement.settledAt).slice(0, 7);
    expect(await listMonthSettlements({ familyId, yearMonth })).toHaveLength(1);

    await undoSettlement({ familyId, settlementId: settlement.id, userId: ME });
    expect(await listMonthSettlements({ familyId, yearMonth })).toHaveLength(0);
  });
});

describe('固定費の自動記録', () => {
  /** 金額が毎回変わる固定費 (毎月 5 日) */
  const POWER = {
    name: '電気代',
    categoryId: 'utilities' as const,
    paidBy: ME,
    amount: null,
    frequency: 'monthly' as const,
    dayOfMonth: 5,
    month: null,
  };

  async function setupRent() {
    const pair = await setupPair();
    // 毎月 27 日、パートナーの口座から家賃 (家賃の担当は自分 → パートナーの立替になる)
    const recurringId = await createRecurring({
      familyId: pair.familyId,
      userId: ME,
      input: {
        name: '家賃',
        categoryId: 'rent',
        paidBy: PARTNER,
        amount: 120000,
        frequency: 'monthly',
        dayOfMonth: 27,
        month: null,
      },
      memberIds: [ME, PARTNER],
      todayKey: '2026-12-10',
      postThisMonth: false,
    });
    return { ...pair, recurringId };
  }

  it('引き落とし日より前は記録しない', async () => {
    const { familyId, context } = await setupRent();
    expect(await postDueRecurring({ familyId, userId: ME, todayKey: '2026-12-26', context })).toBe(0);
  });

  it('引き落とし日を過ぎたら、担当ルールに従って 1 回だけ記録する', async () => {
    const { familyId, context, recurringId } = await setupRent();
    expect(await postDueRecurring({ familyId, userId: ME, todayKey: '2026-12-27', context })).toBe(1);
    // ふたりが続けて開いても二重にならない
    expect(await postDueRecurring({ familyId, userId: PARTNER, todayKey: '2026-12-28', context })).toBe(0);

    const list = await listMonthTransactions({ familyId, yearMonth: '2026-12' });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: `rec_${recurringId}_2026-12`,
      amount: 120000,
      paidBy: PARTNER,
      advance: 120000,
      recurringId,
      memo: '家賃',
    });
    expect((await getRecurring({ familyId, recurringId }))?.lastPostedMonth).toBe('2026-12');
  });

  it('引き落とし日のあと誰も開かないまま月が変わっても、抜けた月の分を記録する', async () => {
    const { familyId, context, recurringId } = await setupRent();
    // 12/27 の引き落としのあと、最初に開いたのが 1/2
    expect(await postDueRecurring({ familyId, userId: ME, todayKey: '2027-01-02', context })).toBe(1);
    const december = await listMonthTransactions({ familyId, yearMonth: '2026-12' });
    expect(december.map((tx) => [tx.id, tx.amount])).toEqual([[`rec_${recurringId}_2026-12`, 120000]]);
    expect(jstDayKey(december[0]!.date)).toBe('2026-12-27');
    // 1 月分はまだ引き落とし日の前
    expect(await listMonthTransactions({ familyId, yearMonth: '2027-01' })).toEqual([]);
  });

  it('自動で記録された支出を消しても、同じ月に作り直さない', async () => {
    const { familyId, context, recurringId } = await setupRent();
    await postDueRecurring({ familyId, userId: ME, todayKey: '2026-12-27', context });
    await deleteTransaction({ familyId, transactionId: `rec_${recurringId}_2026-12` });
    expect(await postDueRecurring({ familyId, userId: ME, todayKey: '2026-12-30', context })).toBe(0);
    // 翌月はまた記録される
    expect(await postDueRecurring({ familyId, userId: ME, todayKey: '2027-01-27', context })).toBe(1);
  });

  it('金額が毎回変わる固定費は自動で記録せず、入力すると記録済みになる', async () => {
    const { familyId, context } = await setupPair();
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
      todayKey: '2026-12-01',
      postThisMonth: false,
    });

    expect(await postDueRecurring({ familyId, userId: ME, todayKey: '2026-12-06', context })).toBe(0);

    await recordRecurringMonth({
      familyId,
      userId: ME,
      recurringId,
      month: '2026-12',
      todayKey: '2026-12-06',
      input: input({ categoryId: 'utilities', amount: 8421, date: '2026-12-05', memo: '電気代' }),
      context,
    });
    expect((await getRecurring({ familyId, recurringId }))?.lastPostedMonth).toBe('2026-12');
  });

  async function setupPower() {
    const pair = await setupPair();
    const recurringId = await createRecurring({
      familyId: pair.familyId,
      userId: ME,
      input: { ...POWER },
      memberIds: [ME, PARTNER],
      todayKey: '2026-11-01',
      postThisMonth: false,
    });
    const record = (userId: string, month: string, todayKey: string, date = todayKey) =>
      recordRecurringMonth({
        familyId: pair.familyId,
        userId,
        recurringId,
        month,
        todayKey,
        input: input({ categoryId: 'utilities', amount: 8421, date, memo: '電気代' }),
        context: pair.context,
      });
    const pending = async (todayKey: string) =>
      pendingMonths((await getRecurring({ familyId: pair.familyId, recurringId }))!, todayKey);
    return { ...pair, recurringId, record, pending };
  }

  it('何か月も開かなくても、抜けた月を 1 件ずつ記録し、もう一度開いても増えない', async () => {
    const { familyId, context, recurringId } = await setupRent();
    // ふたりが同時に開く
    const counts = await Promise.all([
      postDueRecurring({ familyId, userId: ME, todayKey: '2027-02-28', context }),
      postDueRecurring({ familyId, userId: PARTNER, todayKey: '2027-02-28', context }),
    ]);
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(3);
    const list = await listTransactionsForMonths({
      familyId,
      yearMonths: ['2026-12', '2027-01', '2027-02'],
    });
    expect(list.map((tx) => tx.id)).toEqual([
      `rec_${recurringId}_2027-02`,
      `rec_${recurringId}_2027-01`,
      `rec_${recurringId}_2026-12`,
    ]);
    expect(await postDueRecurring({ familyId, userId: ME, todayKey: '2027-02-28', context })).toBe(0);
  });

  it('止めていた間の分は、再開してもさかのぼって記録しない', async () => {
    const { familyId, context, recurringId } = await setupRent();
    const base = {
      familyId,
      recurringId,
      input: {
        name: '家賃',
        categoryId: 'rent' as const,
        paidBy: PARTNER,
        amount: 120000,
        frequency: 'monthly' as const,
        dayOfMonth: 27,
        month: null,
      },
      memberIds: [ME, PARTNER],
    };
    await updateRecurring({ ...base, active: false, todayKey: '2026-12-10' });
    expect(await postDueRecurring({ familyId, userId: ME, todayKey: '2027-03-01', context })).toBe(0);
    // 3/27 の引き落とし日を過ぎてから再開 → 3 月分も作らず、4 月から
    await updateRecurring({ ...base, active: true, todayKey: '2027-03-28' });
    expect(await postDueRecurring({ familyId, userId: ME, todayKey: '2027-03-28', context })).toBe(0);
    expect(await postDueRecurring({ familyId, userId: ME, todayKey: '2027-04-27', context })).toBe(1);
  });

  it('金額が毎回変わるものは、抜けた月を古い順に入力する。日付が翌月でも月は飛ばない', async () => {
    const { familyId, recurringId, record, pending } = await setupPower();
    expect(await pending('2027-01-06')).toEqual(['2026-11', '2026-12', '2027-01']);

    // 新しい月から先には入れられない (古い月が飛んでしまうため)
    await expect(record(ME, '2027-01', '2027-01-06')).rejects.toMatchObject({ code: 'conflict' });

    // 11 月分を 1/6 の日付で入れても、12 月分と 1 月分は残る
    expect(await record(ME, '2026-11', '2027-01-06')).toBe(`rec_${recurringId}_2026-11`);
    expect(await pending('2027-01-06')).toEqual(['2026-12', '2027-01']);
    expect(await listMonthTransactions({ familyId, yearMonth: '2027-01' })).toHaveLength(1);
  });

  it('先月以前の金額が入力待ちのまま固定の金額にすると断り、入力の依頼を残す', async () => {
    const { familyId, recurringId, pending } = await setupPower();
    await expect(
      updateRecurring({
        familyId,
        recurringId,
        input: { ...POWER, amount: 8000 },
        active: true,
        memberIds: [ME, PARTNER],
        todayKey: '2026-12-10',
      }),
    ).rejects.toMatchObject({ code: 'conflict' });
    expect(await pending('2026-12-10')).toEqual(['2026-11', '2026-12']);
  });

  it('ふたりが同時に同じ月の金額を入れても、1 件しか記録しない', async () => {
    const { familyId, record } = await setupPower();
    const results = await Promise.allSettled([
      record(ME, '2026-11', '2026-11-06'),
      record(PARTNER, '2026-11', '2026-11-06'),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await listMonthTransactions({ familyId, yearMonth: '2026-11' })).toHaveLength(1);
  });

  it('「今月はなし」にすると支出を作らずに済み、翌月はまた入力を促す', async () => {
    const { familyId, recurringId, record, pending } = await setupPower();
    const skip = (month: string, todayKey: string) =>
      skipRecurringMonth({ familyId, userId: ME, recurringId, month, todayKey });

    await skip('2026-11', '2026-11-06');
    expect(await pending('2026-11-30')).toEqual([]);
    expect(await listMonthTransactions({ familyId, yearMonth: '2026-11' })).toEqual([]);
    expect(await pending('2026-12-05')).toEqual(['2026-12']);

    // 相手が先に入力していたら、なしにできない
    await record(PARTNER, '2026-12', '2026-12-06');
    await expect(skip('2026-12', '2026-12-06')).rejects.toMatchObject({ code: 'conflict' });
  });

  it('引き落とし日を過ぎてから登録した場合、「今月分も記録する」を選んだときだけ記録する', async () => {
    const { familyId, context } = await setupPair();
    const base = {
      categoryId: 'subscription' as const,
      paidBy: ME,
      amount: 1490,
      frequency: 'monthly' as const,
      dayOfMonth: 1,
      month: null,
    };
    await createRecurring({
      familyId,
      userId: ME,
      input: { ...base, name: 'Netflix' },
      memberIds: [ME, PARTNER],
      todayKey: '2026-12-06',
      postThisMonth: false,
    });
    await createRecurring({
      familyId,
      userId: ME,
      input: { ...base, name: 'Spotify' },
      memberIds: [ME, PARTNER],
      todayKey: '2026-12-06',
      postThisMonth: true,
    });

    expect(await postDueRecurring({ familyId, userId: ME, todayKey: '2026-12-06', context })).toBe(1);
    const list = await listMonthTransactions({ familyId, yearMonth: '2026-12' });
    expect(list.map((tx) => tx.memo)).toEqual(['Spotify']);
  });

  it('一覧は有効なものから引き落とし日の順に並ぶ', async () => {
    const { familyId } = await setupRent();
    const items = await listRecurring(familyId);
    expect(items.map((item) => item.name)).toEqual(['家賃']);
  });
});
