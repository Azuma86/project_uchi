import 'server-only';
import { FieldValue } from 'firebase-admin/firestore';
import { getDb } from '@/lib/firebase/admin';
import { personalExpenseDoc, recurringDoc, transactionDoc } from '@/lib/data/paths';
import { strOrNull, tsToIso } from '@/lib/firebase/converters';
import { conflict, notFound } from '@/lib/errors';
import { shiftMonthKey } from '@/lib/datetime';
import { assertCanUndoCreate } from '@/lib/permissions';
import { recurringMonthOfTransactionId } from '@/lib/money/recurring';
import { deleteReceiptSafely, toTransaction } from '@/lib/data/transactions';
import { logger } from '@/lib/logging/logger';

/**
 * 「記録しました」の「取り消す」。
 *
 * ふつうの削除 (deleteTransaction) と違い、記録する前の状態に戻す。
 * 固定費の金額を入れた記録なら、済んだ月も 1 つ戻して、入力の依頼がまたホームに出るようにする
 * (ふつうの削除は「この月は払わなかった」の意味なので、依頼は戻らない)。
 */
export async function undoCreateTransaction(params: {
  familyId: string;
  transactionId: string;
  userId: string;
  now?: Date;
}): Promise<void> {
  const ref = transactionDoc(params.familyId, params.transactionId);

  const receipt = await getDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw notFound('記録はもう削除されています。');
    const current = toTransaction(snap.id, params.familyId, snap.data() ?? {});
    assertCanUndoCreate({ userId: params.userId, record: current, now: params.now ?? new Date() });

    const month = recurringMonthOfTransactionId(current.id, current.recurringId);
    if (current.recurringId && month) {
      const recurringRef = recurringDoc(params.familyId, current.recurringId);
      const recurringSnap = await tx.get(recurringRef);
      if (recurringSnap.exists) {
        const lastPosted = strOrNull(recurringSnap.data()?.lastPostedMonth);
        if (lastPosted && lastPosted > month) {
          // 戻すと、相手が記録した次の月の分まで未入力に見えてしまう
          throw conflict('次の月の分が記録されているため、取り消せません。');
        }
        tx.update(recurringRef, {
          lastPostedMonth: shiftMonthKey(month, -1),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }
    tx.delete(ref);
    return current.receiptStoragePath;
  });

  if (receipt) await deleteReceiptSafely(params.familyId, receipt);
  logger.info('記録を取り消しました', {
    userId: params.userId,
    familyId: params.familyId,
    action: 'transaction.undo_create',
  });
}

/** 自分だけの記録の「取り消す」。userId はセッションのものだけを渡す。 */
export async function undoCreatePersonalExpense(params: {
  userId: string;
  expenseId: string;
  now?: Date;
}): Promise<void> {
  const ref = personalExpenseDoc(params.userId, params.expenseId);
  await getDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw notFound('記録はもう削除されています。');
    assertCanUndoCreate({
      userId: params.userId,
      record: {
        createdBy: params.userId,
        createdAt: tsToIso(snap.data()?.createdAt),
        settleStatus: 'none',
      },
      now: params.now ?? new Date(),
    });
    tx.delete(ref);
  });
}
