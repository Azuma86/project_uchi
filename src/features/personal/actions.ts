'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth/session';
import {
  createPersonalExpense,
  deletePersonalExpense,
  updatePersonalExpense,
} from '@/lib/data/personal-expenses';
import { undoCreatePersonalExpense } from '@/lib/data/undo-create';
import {
  createPersonalExpenseSchema,
  personalExpenseIdSchema,
  updatePersonalExpenseSchema,
} from '@/lib/validation/schemas';
import { field, toFormState, type FormState } from '@/lib/actions';
import { unauthenticated } from '@/lib/errors';
import { parseYenInput } from '@/lib/format';

/**
 * 自分だけの記録の Server Action。
 *
 * 持ち主は必ずログイン中のユーザー (セッション Cookie を検証した uid) にする。
 * フォームから userId は受け取らないので、他人の記録を作る・変えることはできない。
 * ペアに属さないデータなので requireFamilyAccess は使わない。相手への通知も送らない。
 */

function readExpenseForm(formData: FormData) {
  return {
    date: field(formData, 'date'),
    amount: parseYenInput(field(formData, 'amount')) ?? Number.NaN,
    categoryId: field(formData, 'categoryId'),
    memo: field(formData, 'memo'),
  };
}

async function requireOwnerId(): Promise<string> {
  const user = await getCurrentUser();
  if (!user) throw unauthenticated();
  return user.uid;
}

function revalidateMyPages(): void {
  revalidatePath('/me');
  revalidatePath('/home');
}

export async function createPersonalExpenseAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  let expenseId = '';
  try {
    const parsed = createPersonalExpenseSchema.safeParse({ expense: readExpenseForm(formData) });
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? '入力内容を確認してください。' };
    }
    const userId = await requireOwnerId();
    expenseId = await createPersonalExpense({ userId, input: parsed.data.expense });
  } catch (error) {
    return toFormState(error, { action: 'personal.create' });
  }

  revalidateMyPages();
  redirect(`/me?done=me-saved&id=${expenseId}`);
}

/** 「記録しました」の「取り消す」 */
export async function undoCreatePersonalExpenseAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  try {
    const parsed = personalExpenseIdSchema.safeParse({ expenseId: field(formData, 'id') });
    if (!parsed.success) return { error: '入力内容を確認してください。' };
    const userId = await requireOwnerId();
    await undoCreatePersonalExpense({ userId, expenseId: parsed.data.expenseId });
  } catch (error) {
    return toFormState(error, { action: 'personal.undo_create' });
  }
  revalidateMyPages();
  return { success: '取り消しました' };
}

export async function updatePersonalExpenseAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  let expenseId = '';
  try {
    const parsed = updatePersonalExpenseSchema.safeParse({
      expenseId: field(formData, 'expenseId'),
      expense: readExpenseForm(formData),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? '入力内容を確認してください。' };
    }
    const userId = await requireOwnerId();
    expenseId = parsed.data.expenseId;
    await updatePersonalExpense({ userId, expenseId, input: parsed.data.expense });
  } catch (error) {
    return toFormState(error, { action: 'personal.update' });
  }

  revalidateMyPages();
  redirect(`/me/${expenseId}?done=me-updated`);
}

export async function deletePersonalExpenseAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  try {
    const parsed = personalExpenseIdSchema.safeParse({ expenseId: field(formData, 'expenseId') });
    if (!parsed.success) return { error: '入力内容を確認してください。' };
    const userId = await requireOwnerId();
    await deletePersonalExpense({ userId, expenseId: parsed.data.expenseId });
  } catch (error) {
    return toFormState(error, { action: 'personal.delete' });
  }

  revalidateMyPages();
  redirect('/me?done=me-deleted');
}
