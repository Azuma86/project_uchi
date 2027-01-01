import 'server-only';
import { getHousehold } from '@/lib/data/household';
import { recordRecurringMonth } from '@/lib/data/recurring';
import {
  createTransactionOnce,
  getTransaction,
  type TransactionInput,
} from '@/lib/data/transactions';
import { todayJstDayKey } from '@/lib/datetime';
import { forbidden } from '@/lib/errors';
import { formatYen } from '@/lib/format';
import { notifySafely } from '@/lib/notifications';
import { verifyUploadedObject } from '@/lib/storage/gcs';
import { isPathOwnedByFamily } from '@/lib/storage/paths';
import { CATEGORY_LABEL, type SessionContext } from '@/lib/types';

type RecordParams = {
  session: SessionContext;
  input: TransactionInput;
};

/*
 * ふたりの支出を記録する共通の処理。
 * 'use server' のファイルから export するとそのまま外から呼べてしまうので、ここに分けて置く。
 * 呼び出す前に、入力の検証とペアの所属確認を済ませておくこと。
 */

/** 新しい記録 (記録画面からの保存と、圏外で預かった記録の送信)。同じ ID で何度呼んでも 1 件 */
export async function recordNewExpense({ session, input, id }: RecordParams & { id: string }) {
  const { familyId, userId } = session;
  const household = await getHousehold(familyId);
  let created: boolean;
  try {
    await verifyReceipt(familyId, input.receiptStoragePath);
    const result = await createTransactionOnce({ familyId, userId, input, context: household, id });
    created = result.created;
  } catch (error) {
    // 前に届いていた記録の送り直しなら、そのあとでレシートが外されるなどして検証に通らなくても
    // 「記録済み」とする。断ると、入力し直して 2 件になる
    const existing = await getTransaction({ familyId, transactionId: id });
    if (existing?.createdBy !== userId) throw error;
    created = false;
  }
  if (created) await notifyPartner(session, input);
}

/** 固定費の「入力待ち」からの記録 */
export async function recordRecurringExpense({
  session,
  input,
  recurring,
}: RecordParams & {
  /** どの固定費の、どの月の分か */
  recurring: { id: string; month: string };
}): Promise<string> {
  const { familyId, userId } = session;
  const household = await getHousehold(familyId);
  await verifyReceipt(familyId, input.receiptStoragePath);
  const transactionId = await recordRecurringMonth({
    familyId,
    userId,
    input,
    context: household,
    recurringId: recurring.id,
    month: recurring.month,
    todayKey: todayJstDayKey(),
  });
  await notifyPartner(session, input);
  return transactionId;
}

async function notifyPartner(session: SessionContext, input: TransactionInput): Promise<void> {
  const { members } = await getHousehold(session.familyId);
  const partner = members.find((member) => member.userId !== session.userId);
  if (!partner) return;
  await notifySafely({
    type: 'transaction.created',
    familyId: session.familyId,
    recipients: [{ userId: partner.userId }],
    title: `${session.displayName}さんが記録しました`,
    body: `${CATEGORY_LABEL[input.categoryId]} ${formatYen(input.amount)}`,
    path: '/transactions',
  });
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
