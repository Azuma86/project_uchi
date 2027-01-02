import 'server-only';
import { FieldValue, type DocumentData } from 'firebase-admin/firestore';
import { getDb } from '@/lib/firebase/admin';
import { settlementDoc, settlementsCol, transactionDoc, transactionsCol } from '@/lib/data/paths';
import { num, str, tsToIso } from '@/lib/firebase/converters';
import { endOfJstMonthUtc, startOfJstMonthUtc } from '@/lib/datetime';
import { conflict, notFound } from '@/lib/errors';
import { computeNetBalance } from '@/lib/money/balance';
import { settleStatusFor } from '@/lib/money/shares';
import { toTransaction } from '@/lib/data/transactions';
import { logger } from '@/lib/logging/logger';
import type { Settlement } from '@/lib/types';

/**
 * 精算。
 *
 * 精算すると、その時点で未精算の立替がまとめて「精算済み」になる。
 * 一部だけの精算は MVP では扱わない (どの立替を返したのかが分かりにくくなるため)。
 *
 * 精算済みの記録は金額などを変えられない (src/lib/permissions)。
 * 変えたいときは精算を取り消すと、その精算に含まれていた記録が未精算に戻る。
 */

/** Firestore の transaction で書ける件数の上限 (500) に余裕を持たせた値 */
const MAX_TRANSACTIONS_PER_SETTLEMENT = 450;

function toSettlement(id: string, familyId: string, data: DocumentData): Settlement {
  return {
    id,
    familyId,
    fromUserId: str(data.fromUserId),
    toUserId: str(data.toUserId),
    amount: num(data.amount, 0),
    transactionIds: Array.isArray(data.transactionIds)
      ? data.transactionIds.filter((v: unknown): v is string => typeof v === 'string')
      : [],
    settledAt: tsToIso(data.settledAt),
    createdBy: str(data.createdBy),
  };
}

export async function listSettlements(familyId: string, limit = 20): Promise<Settlement[]> {
  const snap = await settlementsCol(familyId).orderBy('settledAt', 'desc').limit(limit).get();
  return snap.docs.map((doc) => toSettlement(doc.id, familyId, doc.data()));
}

/** その月 (JST) に精算したもの (古い順)。1 項目の範囲条件なので複合インデックスは要らない */
export async function listMonthSettlements(params: {
  familyId: string;
  yearMonth: string;
}): Promise<Settlement[]> {
  const snap = await settlementsCol(params.familyId)
    .where('settledAt', '>=', startOfJstMonthUtc(params.yearMonth))
    .where('settledAt', '<', endOfJstMonthUtc(params.yearMonth))
    .orderBy('settledAt', 'asc')
    .get();
  return snap.docs.map((doc) => toSettlement(doc.id, params.familyId, doc.data()));
}

/**
 * 未精算の立替をまとめて精算する。
 *
 * transaction の中で「未精算の一覧」を読み直してから書くので、
 * 精算ボタンを押した瞬間にパートナーが記録を足しても、その記録ごと精算される
 * (画面に出ていた金額と違えば、結果の金額を画面に表示する)。
 */
export async function settleOpenTransactions(params: {
  familyId: string;
  userId: string;
  memberIds: string[];
}): Promise<Settlement> {
  const db = getDb();
  const settlementRef = settlementsCol(params.familyId).doc();

  const settlement = await db.runTransaction(async (tx) => {
    const snap = await tx.get(
      transactionsCol(params.familyId).where('settleStatus', '==', 'open'),
    );
    if (snap.empty) throw conflict('精算する立替がありません。');
    if (snap.size > MAX_TRANSACTIONS_PER_SETTLEMENT) {
      throw conflict('未精算の記録が多すぎるため、一度に精算できません。');
    }

    const open = snap.docs.map((doc) => toTransaction(doc.id, params.familyId, doc.data()));
    const net = computeNetBalance(open, params.memberIds);
    const [first, second] = params.memberIds;

    // お互いの立替がちょうど相殺された場合も、記録を締めるために精算を作る (金額 0)
    const result: Omit<Settlement, 'id' | 'familyId' | 'settledAt'> = {
      fromUserId: net?.fromUserId ?? first ?? params.userId,
      toUserId: net?.toUserId ?? second ?? params.userId,
      amount: net?.amount ?? 0,
      transactionIds: open.map((t) => t.id),
      createdBy: params.userId,
    };

    tx.create(settlementRef, {
      ...result,
      familyId: params.familyId,
      settledAt: FieldValue.serverTimestamp(),
    });
    for (const doc of snap.docs) {
      tx.update(doc.ref, {
        settleStatus: 'settled',
        settlementId: settlementRef.id,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    return result;
  });

  logger.info('精算しました', {
    userId: params.userId,
    familyId: params.familyId,
    action: 'settlement.create',
    settlementId: settlementRef.id,
    count: settlement.transactionIds.length,
  });

  return {
    ...settlement,
    id: settlementRef.id,
    familyId: params.familyId,
    settledAt: new Date().toISOString(),
  };
}

/**
 * 精算を取り消す。含まれていた記録を未精算に戻し、精算の記録を消す。
 * 記録がそのあと削除されていても (精算済みは削除できないので通常は起きない) 無視する。
 */
export async function undoSettlement(params: {
  familyId: string;
  settlementId: string;
  userId: string;
}): Promise<void> {
  const db = getDb();
  const ref = settlementDoc(params.familyId, params.settlementId);

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw notFound('精算の記録が見つかりません。');
    const settlement = toSettlement(snap.id, params.familyId, snap.data() ?? {});

    const refs = settlement.transactionIds.map((id) => transactionDoc(params.familyId, id));
    const txSnaps = refs.length > 0 ? await tx.getAll(...refs) : [];

    for (const txSnap of txSnaps) {
      if (!txSnap.exists) continue;
      const data = txSnap.data() ?? {};
      if (data.settlementId !== params.settlementId) continue;
      tx.update(txSnap.ref, {
        settleStatus: settleStatusFor(num(data.advance, 0)),
        settlementId: null,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    tx.delete(ref);
  });

  logger.info('精算を取り消しました', {
    userId: params.userId,
    familyId: params.familyId,
    action: 'settlement.undo',
    settlementId: params.settlementId,
  });
}
