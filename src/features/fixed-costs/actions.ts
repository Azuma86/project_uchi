'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireFamilyAccess } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import {
  createRecurring,
  deleteRecurring,
  postDueRecurring,
  skipRecurringMonth,
  updateRecurring,
} from '@/lib/data/recurring';
import {
  createRecurringSchema,
  recurringIdSchema,
  recurringMonthSchema,
  updateRecurringSchema,
} from '@/lib/validation/schemas';
import { checkbox, field, toFormState, type FormState } from '@/lib/actions';
import { parseYenInput } from '@/lib/format';
import { todayJstDayKey } from '@/lib/datetime';
import { isAppError } from '@/lib/errors';

/** 固定費の Server Action */

function readRecurringForm(formData: FormData) {
  const amountText = field(formData, 'amount');
  const month = field(formData, 'month');
  return {
    name: field(formData, 'name'),
    categoryId: field(formData, 'categoryId'),
    paidBy: field(formData, 'paidBy'),
    // 空欄は「毎回入力する」
    amount: amountText === '' ? null : (parseYenInput(amountText) ?? Number.NaN),
    frequency: field(formData, 'frequency'),
    dayOfMonth: Number(field(formData, 'dayOfMonth')),
    month: month === '' ? null : Number(month),
  };
}

function revalidatePages(): void {
  revalidatePath('/fixed-costs');
  revalidatePath('/home');
  revalidatePath('/transactions');
}

export async function createRecurringAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  try {
    const parsed = createRecurringSchema.safeParse({
      familyId: field(formData, 'familyId'),
      recurring: readRecurringForm(formData),
      postThisMonth: checkbox(formData, 'postThisMonth'),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? '入力内容を確認してください。' };
    }

    const session = await requireFamilyAccess(parsed.data.familyId);
    const household = await getHousehold(session.familyId);
    await createRecurring({
      familyId: session.familyId,
      userId: session.userId,
      input: parsed.data.recurring,
      memberIds: household.memberIds,
      todayKey: todayJstDayKey(),
      postThisMonth: parsed.data.postThisMonth,
    });
  } catch (error) {
    return toFormState(error, { action: 'recurring.create' });
  }

  revalidatePages();
  redirect('/fixed-costs?done=fixed-saved');
}

export async function updateRecurringAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  try {
    const parsed = updateRecurringSchema.safeParse({
      familyId: field(formData, 'familyId'),
      recurringId: field(formData, 'recurringId'),
      recurring: readRecurringForm(formData),
      active: checkbox(formData, 'active'),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? '入力内容を確認してください。' };
    }

    const session = await requireFamilyAccess(parsed.data.familyId);
    const household = await getHousehold(session.familyId);
    const todayKey = todayJstDayKey();
    // 引き落とし日を過ぎた分を、変える前の内容で記録しておく (この画面はホームを通らずに開ける)
    await postDueRecurring({
      familyId: session.familyId,
      userId: session.userId,
      todayKey,
      context: household,
    });
    await updateRecurring({
      familyId: session.familyId,
      recurringId: parsed.data.recurringId,
      input: parsed.data.recurring,
      active: parsed.data.active,
      memberIds: household.memberIds,
      todayKey,
    });
  } catch (error) {
    return toFormState(error, { action: 'recurring.update' });
  }

  revalidatePages();
  redirect('/fixed-costs?done=fixed-saved');
}

/**
 * 「今月はなし」。金額が毎回変わる固定費の、その月の入力依頼を支出を作らずに終わらせる。
 * 相手が先に入力・なしにしていたら、そのことをお知らせに出してホームを最新にする。
 */
export async function skipRecurringMonthAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  let done = 'recurring-skipped';
  try {
    const parsed = recurringMonthSchema.safeParse({
      familyId: field(formData, 'familyId'),
      recurringId: field(formData, 'recurringId'),
      month: field(formData, 'month'),
    });
    if (!parsed.success) return { error: '入力内容を確認してください。' };

    const session = await requireFamilyAccess(parsed.data.familyId);
    await skipRecurringMonth({
      familyId: session.familyId,
      userId: session.userId,
      recurringId: parsed.data.recurringId,
      month: parsed.data.month,
      todayKey: todayJstDayKey(),
    });
  } catch (error) {
    if (!isAppError(error) || error.code !== 'conflict') {
      return toFormState(error, { action: 'recurring.skip' });
    }
    done = 'recurring-already';
  }

  revalidatePages();
  redirect(`/home?done=${done}`);
}

export async function deleteRecurringAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  try {
    const parsed = recurringIdSchema.safeParse({
      familyId: field(formData, 'familyId'),
      recurringId: field(formData, 'recurringId'),
    });
    if (!parsed.success) return { error: '入力内容を確認してください。' };

    const session = await requireFamilyAccess(parsed.data.familyId);
    // 消す前に、引き落とし日を過ぎた分を記録しておく
    await postDueRecurring({
      familyId: session.familyId,
      userId: session.userId,
      todayKey: todayJstDayKey(),
      context: await getHousehold(session.familyId),
    });
    await deleteRecurring({ familyId: session.familyId, recurringId: parsed.data.recurringId });
  } catch (error) {
    return toFormState(error, { action: 'recurring.delete' });
  }

  revalidatePages();
  redirect('/fixed-costs?done=fixed-deleted');
}
