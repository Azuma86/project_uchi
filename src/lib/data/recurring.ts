import 'server-only';
import { FieldValue, type DocumentData } from 'firebase-admin/firestore';
import { getDb } from '@/lib/firebase/admin';
import { recurringCol, recurringDoc, transactionDoc } from '@/lib/data/paths';
import { bool, num, numOrNull, str, strOrNull, tsToIso } from '@/lib/firebase/converters';
import { invalidInput, notFound } from '@/lib/errors';
import { monthKeyOfDayKey } from '@/lib/datetime';
import { dueDayKey, initialLastPostedMonth, isDueToday } from '@/lib/money/recurring';
import { buildTransactionFields, type ShareContext } from '@/lib/data/transactions';
import { logger } from '@/lib/logging/logger';
import {
  CATEGORY_IDS,
  RECURRING_FREQUENCIES,
  type CategoryId,
  type RecurringFrequency,
  type RecurringItem,
} from '@/lib/types';

/**
 * 固定費 (家賃・光熱費・通信・サブスクなど)。
 *
 * 金額が決まっているものは、引き落とし日を過ぎたら自動で記録する。
 * 金額が毎回変わるもの (amount = null) は、ホームで「金額を入力してください」と促す。
 *
 * 自動記録のタイミング:
 *   いまは「ホームや履歴を開いたとき」に、その時点で記録すべき分を作る。
 *   Cloud Run は min-instances = 0 で動いており、定期実行の仕組みを足さずに済むため。
 *   通知 (「今月の電気代はいくら?」) と合わせて、Cloud Scheduler からの定期実行に
 *   移すのがフェーズ 2 の予定 (docs/couple-money-design.md)。
 */

export type RecurringInput = {
  name: string;
  categoryId: CategoryId;
  paidBy: string;
  amount: number | null;
  frequency: RecurringFrequency;
  dayOfMonth: number;
  month: number | null;
};

function toRecurring(id: string, familyId: string, data: DocumentData): RecurringItem {
  const frequency = (RECURRING_FREQUENCIES as readonly string[]).includes(data.frequency)
    ? (data.frequency as RecurringFrequency)
    : 'monthly';
  return {
    id,
    familyId,
    name: str(data.name),
    categoryId: (CATEGORY_IDS as readonly string[]).includes(data.categoryId)
      ? (data.categoryId as CategoryId)
      : 'other',
    paidBy: str(data.paidBy),
    amount: numOrNull(data.amount),
    frequency,
    dayOfMonth: num(data.dayOfMonth, 1),
    month: frequency === 'yearly' ? numOrNull(data.month) : null,
    active: bool(data.active, true),
    lastPostedMonth: strOrNull(data.lastPostedMonth),
    createdBy: str(data.createdBy),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

function inputToFields(input: RecurringInput, memberIds: string[]) {
  if (!memberIds.includes(input.paidBy)) {
    throw invalidInput('支払う人を選び直してください。');
  }
  return {
    name: input.name,
    categoryId: input.categoryId,
    paidBy: input.paidBy,
    amount: input.amount,
    frequency: input.frequency,
    dayOfMonth: input.dayOfMonth,
    month: input.frequency === 'yearly' ? input.month : null,
  };
}

/** 一覧 (引き落とし日の順)。件数が少ないので並び替えはメモリ上で行う。 */
export async function listRecurring(familyId: string): Promise<RecurringItem[]> {
  const snap = await recurringCol(familyId).get();
  return snap.docs
    .map((doc) => toRecurring(doc.id, familyId, doc.data()))
    .sort(
      (a, b) =>
        Number(b.active) - Number(a.active) ||
        a.dayOfMonth - b.dayOfMonth ||
        a.name.localeCompare(b.name, 'ja'),
    );
}

export async function getRecurring(params: {
  familyId: string;
  recurringId: string;
}): Promise<RecurringItem | null> {
  const snap = await recurringDoc(params.familyId, params.recurringId).get();
  if (!snap.exists) return null;
  return toRecurring(snap.id, params.familyId, snap.data() ?? {});
}

export async function createRecurring(params: {
  familyId: string;
  userId: string;
  input: RecurringInput;
  memberIds: string[];
  todayKey: string;
  /** 引き落とし日を過ぎてから登録したとき、今月分も記録するか */
  postThisMonth: boolean;
}): Promise<string> {
  const fields = inputToFields(params.input, params.memberIds);
  const now = FieldValue.serverTimestamp();
  const ref = await recurringCol(params.familyId).add({
    ...fields,
    familyId: params.familyId,
    active: true,
    lastPostedMonth: initialLastPostedMonth(fields, params.todayKey, params.postThisMonth),
    createdBy: params.userId,
    createdAt: now,
    updatedAt: now,
  });
  logger.info('固定費を登録しました', {
    userId: params.userId,
    familyId: params.familyId,
    action: 'recurring.create',
    recurringId: ref.id,
  });
  return ref.id;
}

export async function updateRecurring(params: {
  familyId: string;
  recurringId: string;
  input: RecurringInput;
  active: boolean;
  memberIds: string[];
}): Promise<void> {
  const ref = recurringDoc(params.familyId, params.recurringId);
  const snap = await ref.get();
  if (!snap.exists) throw notFound('固定費が見つかりません。');
  await ref.update({
    ...inputToFields(params.input, params.memberIds),
    active: params.active,
    updatedAt: FieldValue.serverTimestamp(),
  });
}

/** 固定費を消しても、これまでに記録した支出は消さない */
export async function deleteRecurring(params: {
  familyId: string;
  recurringId: string;
}): Promise<void> {
  const ref = recurringDoc(params.familyId, params.recurringId);
  const snap = await ref.get();
  if (!snap.exists) throw notFound('固定費が見つかりません。');
  await ref.delete();
}

/**
 * 金額の決まっている固定費のうち、引き落とし日を過ぎて未記録のものを記録する。
 *
 * 二重登録を防ぐ仕組み:
 *   1. 固定費ごとに transaction を張り、その中で lastPostedMonth を読み直す
 *      (ふたりが同時にホームを開いても、片方はやり直しで「記録済み」に気づく)
 *   2. 記録の ID を rec_{固定費ID}_{年月} に固定する (万一の重複でも同じドキュメントになる)
 *   3. 記録を消しても lastPostedMonth は進んだままなので、作り直されない
 *
 * @returns 新しく記録した件数
 */
export async function postDueRecurring(params: {
  familyId: string;
  userId: string;
  todayKey: string;
  context: ShareContext;
  items?: RecurringItem[];
}): Promise<number> {
  const db = getDb();
  const items = params.items ?? (await listRecurring(params.familyId));
  const monthKey = monthKeyOfDayKey(params.todayKey);
  const targets = items.filter(
    (item) =>
      item.amount !== null &&
      isDueToday(item, params.todayKey) &&
      // 支払う人がペアから抜けていたら自動では記録しない (固定費の画面で直してもらう)
      params.context.memberIds.includes(item.paidBy),
  );

  let posted = 0;
  for (const item of targets) {
    const itemRef = recurringDoc(params.familyId, item.id);
    const txRef = transactionDoc(params.familyId, `rec_${item.id}_${monthKey}`);
    try {
      const created = await db.runTransaction(async (tx) => {
        const [itemSnap, txSnap] = await Promise.all([tx.get(itemRef), tx.get(txRef)]);
        if (!itemSnap.exists) return false;
        const current = toRecurring(itemSnap.id, params.familyId, itemSnap.data() ?? {});
        if (current.amount === null || !isDueToday(current, params.todayKey)) return false;

        const now = FieldValue.serverTimestamp();
        tx.update(itemRef, { lastPostedMonth: monthKey, updatedAt: now });
        if (txSnap.exists) return false;

        const fields = buildTransactionFields(
          {
            date: dueDayKey(current, monthKey)!,
            amount: current.amount,
            categoryId: current.categoryId,
            memo: current.name,
            paidBy: current.paidBy,
            burdenMode: 'rule',
            receiptStoragePath: null,
          },
          params.context,
        );
        tx.create(txRef, {
          ...fields,
          familyId: params.familyId,
          recurringId: current.id,
          createdBy: params.userId,
          createdAt: now,
          updatedAt: now,
        });
        return true;
      });
      if (created) posted += 1;
    } catch (error) {
      // 1 件の失敗で画面全体を壊さない。次に開いたときにもう一度試される。
      logger.error('固定費の自動記録に失敗しました', error, {
        familyId: params.familyId,
        action: 'recurring.post',
        recurringId: item.id,
      });
    }
  }

  if (posted > 0) {
    logger.info('固定費を自動で記録しました', {
      familyId: params.familyId,
      action: 'recurring.post',
      count: posted,
    });
  }
  return posted;
}
