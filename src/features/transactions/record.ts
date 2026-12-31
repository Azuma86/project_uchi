import 'server-only';
import { getHousehold } from '@/lib/data/household';
import { recordRecurringMonth } from '@/lib/data/recurring';
import { createTransaction, type TransactionInput } from '@/lib/data/transactions';
import { todayJstDayKey } from '@/lib/datetime';
import { forbidden } from '@/lib/errors';
import { formatYen } from '@/lib/format';
import { notifySafely } from '@/lib/notifications';
import { verifyUploadedObject } from '@/lib/storage/gcs';
import { isPathOwnedByFamily } from '@/lib/storage/paths';
import { CATEGORY_LABEL, type SessionContext } from '@/lib/types';

/**
 * ふたりの支出を記録する共通の処理 (記録画面からの保存と、圏外で預かった記録の送信)。
 * 'use server' のファイルから export するとそのまま外から呼べてしまうので、ここに分けて置く。
 * 呼び出す前に、入力の検証とペアの所属確認を済ませておくこと。
 */
export async function recordPairExpense(params: {
  session: SessionContext;
  input: TransactionInput;
  /** 端末で作った ID。同じ ID でもう一度送っても 2 件にならない */
  id?: string | null;
  /** 固定費の「入力待ち」からの記録なら、その固定費と「どの月の分か」 */
  recurring?: { id: string; month: string } | null;
}): Promise<string> {
  const { session, input, recurring } = params;
  const household = await getHousehold(session.familyId);
  await verifyReceipt(session.familyId, input.receiptStoragePath);

  const base = { familyId: session.familyId, userId: session.userId, input, context: household };
  const transactionId = recurring
    ? await recordRecurringMonth({
        ...base,
        recurringId: recurring.id,
        month: recurring.month,
        todayKey: todayJstDayKey(),
      })
    : await createTransaction({ ...base, id: params.id });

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
  return transactionId;
}

/** レシートが指定されている場合、実物の存在とサイズ・形式を検証する */
export async function verifyReceipt(
  familyId: string,
  receiptStoragePath: string | null,
): Promise<void> {
  if (!receiptStoragePath) return;
  if (!isPathOwnedByFamily(receiptStoragePath, familyId)) {
    throw forbidden('レシートの保存先が正しくありません。');
  }
  await verifyUploadedObject({ storagePath: receiptStoragePath, familyId, kind: 'receipt' });
}
