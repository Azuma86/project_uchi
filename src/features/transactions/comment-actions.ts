'use server';

import { revalidatePath } from 'next/cache';
import { requireFamilyAccess } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { addComment, deleteComment, markCommentsRead } from '@/lib/data/comments';
import { addCommentSchema, commentIdSchema, transactionIdSchema } from '@/lib/validation/schemas';
import { field, toFormState, type FormState } from '@/lib/actions';
import { notifySafely } from '@/lib/notifications';

/** 記録へのひとことの Server Action */

function revalidateCommentPages(transactionId: string): void {
  revalidatePath('/home');
  revalidatePath('/transactions');
  revalidatePath(`/transactions/${transactionId}`);
}

export async function addCommentAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    const parsed = addCommentSchema.safeParse({
      familyId: field(formData, 'familyId'),
      transactionId: field(formData, 'transactionId'),
      text: field(formData, 'text'),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? '入力内容を確認してください。' };
    }

    const { transactionId, text } = parsed.data;
    const session = await requireFamilyAccess(parsed.data.familyId);
    const household = await getHousehold(session.familyId);
    await addComment({
      familyId: session.familyId,
      transactionId,
      userId: session.userId,
      memberIds: household.memberIds,
      text,
    });

    const partner = household.members.find((member) => member.userId !== session.userId);
    if (partner) {
      await notifySafely({
        type: 'transaction.commented',
        familyId: session.familyId,
        recipients: [{ userId: partner.userId }],
        title: `${session.displayName}さんからひとこと`,
        body: text,
        path: `/transactions/${transactionId}`,
      });
    }

    revalidateCommentPages(transactionId);
    return { success: '送りました' };
  } catch (error) {
    return toFormState(error, { action: 'comment.create' });
  }
}

export async function deleteCommentAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  try {
    const parsed = commentIdSchema.safeParse({
      familyId: field(formData, 'familyId'),
      transactionId: field(formData, 'transactionId'),
      commentId: field(formData, 'commentId'),
    });
    if (!parsed.success) return { error: '入力内容を確認してください。' };

    const session = await requireFamilyAccess(parsed.data.familyId);
    await deleteComment({
      familyId: session.familyId,
      transactionId: parsed.data.transactionId,
      commentId: parsed.data.commentId,
      userId: session.userId,
    });
    revalidateCommentPages(parsed.data.transactionId);
    return { success: '消しました' };
  } catch (error) {
    return toFormState(error, { action: 'comment.delete' });
  }
}

/**
 * 詳細画面を開いたときに、相手のひとことを読んだことにする。
 * 画面の表示 (GET) の中では書き込まず、表示されたあとにブラウザから呼ぶ。
 * 失敗しても「届いています」が残るだけなので、エラーは画面に出さない。
 */
export async function markCommentsReadAction(input: {
  familyId: string;
  transactionId: string;
}): Promise<void> {
  try {
    const parsed = transactionIdSchema.safeParse(input);
    if (!parsed.success) return;
    const session = await requireFamilyAccess(parsed.data.familyId);
    await markCommentsRead({
      familyId: session.familyId,
      transactionId: parsed.data.transactionId,
      userId: session.userId,
    });
    revalidatePath('/home');
  } catch (error) {
    toFormState(error, { action: 'comment.read' });
  }
}
