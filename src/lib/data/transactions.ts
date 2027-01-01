import 'server-only';
import { FieldValue, Timestamp, type DocumentData } from 'firebase-admin/firestore';
import { getDb } from '@/lib/firebase/admin';
import { transactionDoc, transactionsCol } from '@/lib/data/paths';
import { createOnce } from '@/lib/data/create-once';
import { bool, num, str, strList, strOrNull, tsToIso } from '@/lib/firebase/converters';
import { invalidInput, notFound } from '@/lib/errors';
import { jstInputToUtc, jstMonthKey } from '@/lib/datetime';
import { computeShares, settleStatusFor } from '@/lib/money/shares';
import { assertCanModifyTransaction } from '@/lib/permissions';
import { deleteObject } from '@/lib/storage/gcs';
import { logger } from '@/lib/logging/logger';
import {
  BURDEN_MODES,
  CATEGORY_IDS,
  SETTLE_STATUSES,
  type BurdenMode,
  type CategoryId,
  type CategoryRules,
  type SettleStatus,
  type Transaction,
  type TransactionComment,
} from '@/lib/types';

/**
 * 支出の記録。
 *
 * 集計方針 (docs/adr/006-aggregation.md と同じ考え方):
 *   ふたりで月に多くて百数十件という規模なので、「その月の記録を 1 クエリで取得して
 *   アプリ側で合計する」方式にしている。集計用ドキュメントは持たない。
 *
 * 負担額 (shares) と立替額 (advance) は書き込み時に確定させる。
 *   - あとで担当ルールを変えても、過去の記録の負担は変わらない
 *   - 一覧や集計のたびに計算し直さなくてよい
 * 計算は src/lib/money/shares.ts の純粋関数で行い、記録画面のプレビューと共通にしている。
 */

/** 記録の入力 (Server Action でバリデーション済み) */
export type TransactionInput = {
  /** JST の日付キー "2026-12-06" */
  date: string;
  amount: number;
  categoryId: CategoryId;
  memo: string;
  paidBy: string;
  burdenMode: BurdenMode;
  receiptStoragePath: string | null;
};

/** 負担額の計算に必要なペアの情報 */
export type ShareContext = {
  rules: CategoryRules;
  memberIds: string[];
};

function parseShares(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object') return {};
  const result: Record<string, number> = {};
  for (const [userId, share] of Object.entries(value as Record<string, unknown>)) {
    if (typeof share === 'number' && Number.isFinite(share)) result[userId] = share;
  }
  return result;
}

function parseComments(value: unknown): TransactionComment[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry: DocumentData) => ({
      id: str(entry?.id),
      userId: str(entry?.userId),
      text: str(entry?.text),
      createdAt: tsToIso(entry?.createdAt),
      read: bool(entry?.read),
    }))
    .filter((comment) => comment.id && comment.text);
}

export function toTransaction(id: string, familyId: string, data: DocumentData): Transaction {
  return {
    id,
    familyId,
    date: tsToIso(data.date),
    yearMonth: str(data.yearMonth),
    amount: num(data.amount, 0),
    categoryId: (CATEGORY_IDS as readonly string[]).includes(data.categoryId)
      ? (data.categoryId as CategoryId)
      : 'other',
    memo: str(data.memo),
    paidBy: str(data.paidBy),
    burdenMode: (BURDEN_MODES as readonly string[]).includes(data.burdenMode)
      ? (data.burdenMode as BurdenMode)
      : 'rule',
    shares: parseShares(data.shares),
    advance: num(data.advance, 0),
    settleStatus: (SETTLE_STATUSES as readonly string[]).includes(data.settleStatus)
      ? (data.settleStatus as SettleStatus)
      : 'none',
    settlementId: strOrNull(data.settlementId),
    recurringId: strOrNull(data.recurringId),
    receiptStoragePath: strOrNull(data.receiptStoragePath),
    comments: parseComments(data.comments),
    commentUnreadBy: strList(data.commentUnreadBy),
    createdBy: str(data.createdBy),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

/**
 * 入力から保存するフィールドを組み立てる (負担額の計算を含む)。
 * 払った人がペアのメンバーでなければ拒否する — クライアントが他人の UID を
 * 送ってきても、ペアの外の人を「払った人」にはできない。
 */
export function buildTransactionFields(input: TransactionInput, context: ShareContext) {
  if (!context.memberIds.includes(input.paidBy)) {
    throw invalidInput('払った人を選び直してください。');
  }
  const date = jstInputToUtc(input.date);
  const { shares, advance } = computeShares({
    amount: input.amount,
    paidBy: input.paidBy,
    categoryId: input.categoryId,
    burdenMode: input.burdenMode,
    rules: context.rules,
    memberIds: context.memberIds,
  });
  return {
    date: Timestamp.fromDate(date),
    // 月次の一覧・集計を「単一フィールドの等価条件」で引けるように非正規化する。
    // JST の月を書き込み時に 1 回だけ確定させるので、月末深夜の記録が
    // 翌月に計上されるようなタイムゾーンのずれが構造的に起きない。
    yearMonth: jstMonthKey(date),
    amount: input.amount,
    categoryId: input.categoryId,
    memo: input.memo,
    paidBy: input.paidBy,
    burdenMode: input.burdenMode,
    shares,
    advance,
    settleStatus: settleStatusFor(advance),
    settlementId: null,
    receiptStoragePath: input.receiptStoragePath,
  };
}

/** 新しい順 (日付 → 記録した時刻) に並べる */
export function sortNewestFirst(list: Transaction[]): Transaction[] {
  return list.sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
  );
}

export async function getTransaction(params: {
  familyId: string;
  transactionId: string;
}): Promise<Transaction | null> {
  const snap = await transactionDoc(params.familyId, params.transactionId).get();
  if (!snap.exists) return null;
  return toTransaction(snap.id, params.familyId, snap.data() ?? {});
}

/**
 * その月の記録。一覧と集計の両方に使う。
 * read 回数 = その月の記録の件数。
 */
export async function listMonthTransactions(params: {
  familyId: string;
  yearMonth: string;
}): Promise<Transaction[]> {
  const snap = await transactionsCol(params.familyId)
    .where('yearMonth', '==', params.yearMonth)
    .orderBy('date', 'desc')
    .get();
  return sortNewestFirst(snap.docs.map((doc) => toTransaction(doc.id, params.familyId, doc.data())));
}

/** `in` クエリに渡せる値の上限 (Firestore の制限) */
const MAX_MONTHS_PER_QUERY = 30;

/**
 * 複数の月の記録 (レポート用)。`yearMonth in [...]` の 1 クエリで取得する。
 * orderBy を付けないので複合インデックスは要らない。read 回数 = その期間の記録の件数。
 * (設計判断は docs/adr/007-report-aggregation.md を参照)
 */
export async function listTransactionsForMonths(params: {
  familyId: string;
  yearMonths: readonly string[];
}): Promise<Transaction[]> {
  const months = [...new Set(params.yearMonths)];
  if (months.length === 0) return [];
  if (months.length > MAX_MONTHS_PER_QUERY) {
    throw invalidInput(`一度に読める月は ${MAX_MONTHS_PER_QUERY} か月までです`);
  }
  const snap = await transactionsCol(params.familyId).where('yearMonth', 'in', months).get();
  return sortNewestFirst(snap.docs.map((doc) => toTransaction(doc.id, params.familyId, doc.data())));
}

/**
 * 未精算の立替。等価条件 1 つなので複合インデックスは要らない。
 * 立替の無い記録 (settleStatus == 'none') は読まないので、記録が増えても read は増えない。
 */
export async function listOpenTransactions(familyId: string): Promise<Transaction[]> {
  const snap = await transactionsCol(familyId).where('settleStatus', '==', 'open').get();
  return sortNewestFirst(snap.docs.map((doc) => toTransaction(doc.id, familyId, doc.data())));
}

/** 記録を作る。固定費の「入力待ち」からの記録は recurring.ts の recordRecurringMonth を使う。 */
export async function createTransaction(
  params: Parameters<typeof createTransactionOnce>[0],
): Promise<string> {
  return (await createTransactionOnce(params)).id;
}

/** createTransaction と同じ。前に届いていた記録の送り直しだったか (created: false) も返す */
export async function createTransactionOnce(params: {
  familyId: string;
  userId: string;
  input: TransactionInput;
  context: ShareContext;
  /** 端末で作った ID (UUID)。前に届いていた記録をもう一度送っても 2 件にしない */
  id?: string | null;
}): Promise<{ id: string; created: boolean }> {
  const fields = buildTransactionFields(params.input, params.context);
  const col = transactionsCol(params.familyId);
  const ref = params.id ? col.doc(params.id) : col.doc();
  const now = FieldValue.serverTimestamp();
  const created = await createOnce(ref, params.userId, {
    ...fields,
    familyId: params.familyId,
    recurringId: null,
    createdBy: params.userId,
    createdAt: now,
    updatedAt: now,
  });
  if (!created) return { id: ref.id, created };

  logger.info('支出を記録しました', {
    userId: params.userId,
    familyId: params.familyId,
    action: 'transaction.create',
    transactionId: ref.id,
    // 金額・店名はログに出さない
  });
  return { id: ref.id, created };
}

/**
 * 記録を更新する。
 * transaction で「今の状態」を読んでから書くので、読んでから書くまでの間に
 * パートナーが精算した場合は「精算済み」として拒否される (Lost Update の防止)。
 */
export async function updateTransaction(params: {
  familyId: string;
  transactionId: string;
  userId: string;
  input: TransactionInput;
  context: ShareContext;
}): Promise<void> {
  const db = getDb();
  const ref = transactionDoc(params.familyId, params.transactionId);
  const fields = buildTransactionFields(params.input, params.context);

  const previousReceipt = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw notFound('記録が見つかりません。');
    const current = toTransaction(snap.id, params.familyId, snap.data() ?? {});
    assertCanModifyTransaction(current);
    tx.update(ref, { ...fields, updatedAt: FieldValue.serverTimestamp() });
    return current.receiptStoragePath;
  });

  // レシートを撮り直した・外した場合は古い画像を消す (失敗しても記録の更新は成功扱い)
  if (previousReceipt && previousReceipt !== fields.receiptStoragePath) {
    await deleteReceiptSafely(params.familyId, previousReceipt);
  }
}

/**
 * 負担の付け方だけを変える (「おごりにする」)。
 * 金額や払った人はそのままで、負担額と立替額を計算し直す。
 */
export async function changeTransactionBurden(params: {
  familyId: string;
  transactionId: string;
  burdenMode: BurdenMode;
  context: ShareContext;
}): Promise<Transaction> {
  const db = getDb();
  const ref = transactionDoc(params.familyId, params.transactionId);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw notFound('記録が見つかりません。');
    const current = toTransaction(snap.id, params.familyId, snap.data() ?? {});
    assertCanModifyTransaction(current);

    const { shares, advance } = computeShares({
      amount: current.amount,
      paidBy: current.paidBy,
      categoryId: current.categoryId,
      burdenMode: params.burdenMode,
      rules: params.context.rules,
      memberIds: params.context.memberIds,
    });
    const settleStatus = settleStatusFor(advance);
    tx.update(ref, {
      burdenMode: params.burdenMode,
      shares,
      advance,
      settleStatus,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { ...current, burdenMode: params.burdenMode, shares, advance, settleStatus };
  });
}

export async function deleteTransaction(params: {
  familyId: string;
  transactionId: string;
}): Promise<void> {
  const db = getDb();
  const ref = transactionDoc(params.familyId, params.transactionId);

  const receipt = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw notFound('記録が見つかりません。');
    const current = toTransaction(snap.id, params.familyId, snap.data() ?? {});
    assertCanModifyTransaction(current);
    tx.delete(ref);
    return current.receiptStoragePath;
  });

  if (receipt) await deleteReceiptSafely(params.familyId, receipt);
}

export async function deleteReceiptSafely(familyId: string, storagePath: string): Promise<void> {
  try {
    await deleteObject({ storagePath, familyId });
  } catch (error) {
    logger.error('レシート画像の削除に失敗しました', error, {
      familyId,
      action: 'transaction.delete_receipt',
    });
  }
}
