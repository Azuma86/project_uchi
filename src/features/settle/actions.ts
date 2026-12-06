'use server';

import { revalidatePath } from 'next/cache';
import { requireFamilyAccess } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { settleOpenTransactions, undoSettlement } from '@/lib/data/settlements';
import { settleSchema, settlementIdSchema } from '@/lib/validation/schemas';
import { field, toFormState, type FormState } from '@/lib/actions';
import { formatYen } from '@/lib/format';
import { notifySafely } from '@/lib/notifications';

/**
 * 精算の Server Action。
 * 精算する金額はクライアントから受け取らず、サーバーが未精算の記録から計算し直す。
 */

function revalidateMoneyPages(): void {
  revalidatePath('/home');
  revalidatePath('/transactions');
  revalidatePath('/settle');
}

export async function settleAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    const parsed = settleSchema.safeParse({ familyId: field(formData, 'familyId') });
    if (!parsed.success) return { error: '入力内容を確認してください。' };

    const session = await requireFamilyAccess(parsed.data.familyId);
    const household = await getHousehold(session.familyId);
    const settlement = await settleOpenTransactions({
      familyId: session.familyId,
      userId: session.userId,
      memberIds: household.memberIds,
    });

    const partner = household.members.find((member) => member.userId !== session.userId);
    if (partner) {
      await notifySafely({
        type: 'settlement.created',
        familyId: session.familyId,
        recipients: [{ userId: partner.userId }],
        title: `${session.displayName}さんが精算を記録しました`,
        body: settlement.amount > 0 ? formatYen(settlement.amount) : '立替は相殺されました',
        path: '/settle',
      });
    }

    revalidateMoneyPages();
    return {
      success:
        settlement.amount > 0
          ? `${formatYen(settlement.amount)} の精算を記録しました。`
          : '立替が相殺されたので、精算済みにしました。',
    };
  } catch (error) {
    return toFormState(error, { action: 'settlement.create' });
  }
}

export async function undoSettlementAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  try {
    const parsed = settlementIdSchema.safeParse({
      familyId: field(formData, 'familyId'),
      settlementId: field(formData, 'settlementId'),
    });
    if (!parsed.success) return { error: '入力内容を確認してください。' };

    const session = await requireFamilyAccess(parsed.data.familyId);
    await undoSettlement({
      familyId: session.familyId,
      settlementId: parsed.data.settlementId,
      userId: session.userId,
    });

    const household = await getHousehold(session.familyId);
    const partner = household.members.find((member) => member.userId !== session.userId);
    if (partner) {
      await notifySafely({
        type: 'settlement.undone',
        familyId: session.familyId,
        recipients: [{ userId: partner.userId }],
        title: `${session.displayName}さんが精算を取り消しました`,
        body: '含まれていた立替は未精算に戻りました',
        path: '/settle',
      });
    }

    revalidateMoneyPages();
    return { success: '精算を取り消しました。含まれていた立替は未精算に戻りました。' };
  } catch (error) {
    return toFormState(error, { action: 'settlement.undo' });
  }
}
