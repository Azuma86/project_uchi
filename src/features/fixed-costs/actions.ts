'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireFamilyAccess } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import {
  createRecurring,
  deleteRecurring,
  updateRecurring,
} from '@/lib/data/recurring';
import {
  createRecurringSchema,
  recurringIdSchema,
  updateRecurringSchema,
} from '@/lib/validation/schemas';
import { checkbox, field, toFormState, type FormState } from '@/lib/actions';
import { parseYenInput } from '@/lib/format';
import { todayJstDayKey } from '@/lib/datetime';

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
    await updateRecurring({
      familyId: session.familyId,
      recurringId: parsed.data.recurringId,
      input: parsed.data.recurring,
      active: parsed.data.active,
      memberIds: household.memberIds,
      todayKey: todayJstDayKey(),
    });
  } catch (error) {
    return toFormState(error, { action: 'recurring.update' });
  }

  revalidatePages();
  redirect('/fixed-costs?done=fixed-saved');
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
    await deleteRecurring({ familyId: session.familyId, recurringId: parsed.data.recurringId });
  } catch (error) {
    return toFormState(error, { action: 'recurring.delete' });
  }

  revalidatePages();
  redirect('/fixed-costs?done=fixed-deleted');
}
