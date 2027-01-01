import 'server-only';
import { FieldValue, Timestamp, type DocumentData } from 'firebase-admin/firestore';
import { getDb } from '@/lib/firebase/admin';
import { createOnce } from '@/lib/data/create-once';
import { personalExpenseDoc, personalExpensesCol } from '@/lib/data/paths';
import { num, str, tsToIso } from '@/lib/firebase/converters';
import { notFound } from '@/lib/errors';
import { jstInputToUtc, jstMonthKey } from '@/lib/datetime';
import { logger } from '@/lib/logging/logger';
import { CATEGORY_IDS, type CategoryId, type PersonalExpense } from '@/lib/types';

/**
 * 自分だけの記録 (users/{userId}/personalExpenses)。
 *
 * - 持ち主の userId は必ずサーバーのセッションから渡す。パスに userId が入るので、
 *   他人の記録の ID を渡されても、自分のコレクションには無いので見つからない
 * - ペアに属さないので、ペアを抜けても・別のペアに入っても残る
 * - 負担・立替・精算はない。yearMonth はふたりの記録と同じく JST で書き込み時に確定する
 * 設計の理由は docs/adr/008-personal-expenses.md を参照。
 */

/** 自分だけの記録の入力 (Server Action でバリデーション済み) */
export type PersonalExpenseInput = {
  /** JST の日付キー "2026-12-06" */
  date: string;
  amount: number;
  categoryId: CategoryId;
  memo: string;
};

export function toPersonalExpense(id: string, data: DocumentData): PersonalExpense {
  return {
    id,
    date: tsToIso(data.date),
    yearMonth: str(data.yearMonth),
    amount: num(data.amount, 0),
    categoryId: (CATEGORY_IDS as readonly string[]).includes(data.categoryId)
      ? (data.categoryId as CategoryId)
      : 'other',
    memo: str(data.memo),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

function buildFields(input: PersonalExpenseInput) {
  const date = jstInputToUtc(input.date);
  return {
    date: Timestamp.fromDate(date),
    yearMonth: jstMonthKey(date),
    amount: input.amount,
    categoryId: input.categoryId,
    memo: input.memo,
  };
}

export async function getPersonalExpense(params: {
  userId: string;
  expenseId: string;
}): Promise<PersonalExpense | null> {
  const snap = await personalExpenseDoc(params.userId, params.expenseId).get();
  if (!snap.exists) return null;
  return toPersonalExpense(snap.id, snap.data() ?? {});
}

/** その月の自分だけの記録 (新しい順)。read 回数 = その月の件数 */
export async function listMonthPersonalExpenses(params: {
  userId: string;
  yearMonth: string;
}): Promise<PersonalExpense[]> {
  const snap = await personalExpensesCol(params.userId)
    .where('yearMonth', '==', params.yearMonth)
    .orderBy('date', 'desc')
    .get();
  return snap.docs
    .map((doc) => toPersonalExpense(doc.id, doc.data()))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

export async function createPersonalExpense(params: {
  userId: string;
  input: PersonalExpenseInput;
  /** 端末で作った ID (UUID)。前に届いていた記録をもう一度送っても 2 件にしない */
  id?: string | null;
}): Promise<string> {
  const col = personalExpensesCol(params.userId);
  const ref = params.id ? col.doc(params.id) : col.doc();
  const now = FieldValue.serverTimestamp();
  const created = await createOnce(ref, null, {
    ...buildFields(params.input),
    createdAt: now,
    updatedAt: now,
  });
  if (!created) return ref.id;
  logger.info('自分だけの支出を記録しました', {
    userId: params.userId,
    action: 'personal.create',
    // 金額・メモはログに出さない
  });
  return ref.id;
}

export async function updatePersonalExpense(params: {
  userId: string;
  expenseId: string;
  input: PersonalExpenseInput;
}): Promise<void> {
  const ref = personalExpenseDoc(params.userId, params.expenseId);
  const fields = buildFields(params.input);
  await getDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw notFound('記録が見つかりません。');
    tx.update(ref, { ...fields, updatedAt: FieldValue.serverTimestamp() });
  });
}

export async function deletePersonalExpense(params: {
  userId: string;
  expenseId: string;
}): Promise<void> {
  const ref = personalExpenseDoc(params.userId, params.expenseId);
  await getDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw notFound('記録が見つかりません。');
    tx.delete(ref);
  });
}
