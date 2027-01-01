'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireFamilyAccess } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import {
  changeTransactionBurden,
  createTransaction,
  deleteTransaction,
  getTransaction,
  updateTransaction,
} from '@/lib/data/transactions';
import { recordRecurringMonth } from '@/lib/data/recurring';
import { undoCreateTransaction } from '@/lib/data/undo-create';
import {
  createTransactionSchema,
  transactionIdSchema,
  updateTransactionSchema,
} from '@/lib/validation/schemas';
import { field, toFormState, type FormState } from '@/lib/actions';
import { todayJstDayKey } from '@/lib/datetime';
import { formatYen, parseYenInput } from '@/lib/format';
import { canTreat } from '@/lib/permissions';
import { forbidden, notFound } from '@/lib/errors';
import { verifyUploadedObject } from '@/lib/storage/gcs';
import { isPathOwnedByFamily } from '@/lib/storage/paths';
import { notifySafely } from '@/lib/notifications';
import { CATEGORY_LABEL } from '@/lib/types';
import { logger } from '@/lib/logging/logger';

/**
 * 支出の記録の Server Action。
 *
 * どの操作でも必ず
 *   1. ペアの所属確認 (requireFamilyAccess)
 *   2. 入力の検証 (Zod)
 *   3. 「払った人」がペアのメンバーかの確認 (データ層の buildTransactionFields)
 *   4. 精算済みかどうかの確認 (データ層が transaction の中で判定)
 * を通す。負担額はクライアントから受け取らず、サーバーで計算し直す。
 */

function readTransactionForm(formData: FormData) {
  return {
    date: field(formData, 'date'),
    amount: parseYenInput(field(formData, 'amount')) ?? Number.NaN,
    categoryId: field(formData, 'categoryId'),
    memo: field(formData, 'memo'),
    paidBy: field(formData, 'paidBy'),
    burdenMode: field(formData, 'burdenMode') || 'rule',
    receiptStoragePath: field(formData, 'receiptStoragePath') || null,
  };
}

/** レシートが指定されている場合、実物の存在とサイズ・形式を検証する */
async function verifyReceipt(familyId: string, receiptStoragePath: string | null): Promise<void> {
  if (!receiptStoragePath) return;
  if (!isPathOwnedByFamily(receiptStoragePath, familyId)) {
    throw forbidden('レシートの保存先が正しくありません。');
  }
  await verifyUploadedObject({ storagePath: receiptStoragePath, familyId, kind: 'receipt' });
}

function revalidateMoneyPages(): void {
  revalidatePath('/home');
  revalidatePath('/transactions');
  revalidatePath('/settle');
}

export async function createTransactionAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  let transactionId = '';
  try {
    const recurringId = field(formData, 'recurringId');
    const parsed = createTransactionSchema.safeParse({
      familyId: field(formData, 'familyId'),
      transaction: readTransactionForm(formData),
      recurring: recurringId ? { id: recurringId, month: field(formData, 'recurringMonth') } : null,
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? '入力内容を確認してください。' };
    }

    const session = await requireFamilyAccess(parsed.data.familyId);
    const household = await getHousehold(session.familyId);
    const { transaction: input, recurring } = parsed.data;
    await verifyReceipt(session.familyId, input.receiptStoragePath);

    const base = { familyId: session.familyId, userId: session.userId, input, context: household };
    if (recurring) {
      transactionId = await recordRecurringMonth({
        ...base,
        recurringId: recurring.id,
        month: recurring.month,
        todayKey: todayJstDayKey(),
      });
    } else {
      transactionId = await createTransaction(base);
    }

    const partner = household.members.find((member) => member.userId !== session.userId);
    if (partner) {
      await notifySafely({
        type: 'transaction.created',
        familyId: session.familyId,
        recipients: [{ userId: partner.userId }],
        title: `${session.displayName}さんが記録しました`,
        body: `${CATEGORY_LABEL[input.categoryId]} ${formatYen(input.amount)}`,
        path: '/transactions',
      });
    }
  } catch (error) {
    return toFormState(error, { action: 'transaction.create' });
  }

  revalidateMoneyPages();
  // 続けて記録しやすいよう、ホームに戻って「記録しました」を出す (id は「取り消す」に使う)
  redirect(`/home?done=saved&id=${transactionId}`);
}

/** 「記録しました」の「取り消す」。記録する前の状態に戻す。画面は移らず、結果をお知らせに出す。 */
export async function undoCreateTransactionAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  try {
    const parsed = transactionIdSchema.safeParse({
      familyId: field(formData, 'familyId'),
      transactionId: field(formData, 'id'),
    });
    if (!parsed.success) return { error: '入力内容を確認してください。' };

    const session = await requireFamilyAccess(parsed.data.familyId);
    await undoCreateTransaction({
      familyId: session.familyId,
      transactionId: parsed.data.transactionId,
      userId: session.userId,
    });
  } catch (error) {
    return toFormState(error, { action: 'transaction.undo_create' });
  }
  revalidateMoneyPages();
  return { success: '取り消しました' };
}

export async function updateTransactionAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  let transactionId = '';
  try {
    const parsed = updateTransactionSchema.safeParse({
      familyId: field(formData, 'familyId'),
      transactionId: field(formData, 'transactionId'),
      transaction: readTransactionForm(formData),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? '入力内容を確認してください。' };
    }

    const session = await requireFamilyAccess(parsed.data.familyId);
    const household = await getHousehold(session.familyId);
    transactionId = parsed.data.transactionId;
    await verifyReceipt(session.familyId, parsed.data.transaction.receiptStoragePath);

    await updateTransaction({
      familyId: session.familyId,
      transactionId,
      userId: session.userId,
      input: parsed.data.transaction,
      context: household,
    });
  } catch (error) {
    return toFormState(error, { action: 'transaction.update' });
  }

  revalidateMoneyPages();
  redirect(`/transactions/${transactionId}?done=updated`);
}

/**
 * 「おごりにする」: 払った人が全額持つように変え、立替をなくす。
 * 払った本人だけができる (立て替えてもらった側が自分でおごりにするのは筋が違う)。
 */
export async function treatTransactionAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  try {
    const parsed = transactionIdSchema.safeParse({
      familyId: field(formData, 'familyId'),
      transactionId: field(formData, 'transactionId'),
    });
    if (!parsed.success) return { error: '入力内容を確認してください。' };

    const session = await requireFamilyAccess(parsed.data.familyId);
    const existing = await getTransaction({
      familyId: session.familyId,
      transactionId: parsed.data.transactionId,
    });
    if (!existing) throw notFound('記録が見つかりません。');
    if (!canTreat({ userId: session.userId, tx: existing })) {
      throw forbidden('この記録はおごりにできません。');
    }

    const household = await getHousehold(session.familyId);
    await changeTransactionBurden({
      familyId: session.familyId,
      transactionId: existing.id,
      burdenMode: 'payer',
      context: household,
    });

    revalidateMoneyPages();
    revalidatePath(`/transactions/${existing.id}`);
    return { success: 'おごりにしました。立替はなくなりました。' };
  } catch (error) {
    return toFormState(error, { action: 'transaction.treat' });
  }
}

export async function deleteTransactionAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  try {
    const parsed = transactionIdSchema.safeParse({
      familyId: field(formData, 'familyId'),
      transactionId: field(formData, 'transactionId'),
    });
    if (!parsed.success) return { error: '入力内容を確認してください。' };

    const session = await requireFamilyAccess(parsed.data.familyId);
    await deleteTransaction({
      familyId: session.familyId,
      transactionId: parsed.data.transactionId,
    });

    logger.info('記録を削除しました', {
      userId: session.userId,
      familyId: session.familyId,
      action: 'transaction.delete',
    });
  } catch (error) {
    return toFormState(error, { action: 'transaction.delete' });
  }

  revalidateMoneyPages();
  redirect('/transactions?done=deleted');
}
