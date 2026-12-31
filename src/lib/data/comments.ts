import 'server-only';
import { randomUUID } from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { getDb } from '@/lib/firebase/admin';
import { transactionDoc, transactionsCol } from '@/lib/data/paths';
import { conflict, forbidden, notFound } from '@/lib/errors';
import { MAX_COMMENTS } from '@/lib/comments';
import { sortNewestFirst, toTransaction } from '@/lib/data/transactions';
import { logger } from '@/lib/logging/logger';
import type { Transaction, TransactionComment } from '@/lib/types';

/**
 * 記録へのひとこと。
 *
 * 記録のドキュメントの中に配列で持つ (別コレクションにしない)。
 *   - 一覧で「ひとことあり」を出すのに、追加の読み取りが要らない
 *   - 記録を消せば一緒に消える
 * 金額・負担・精算の状態には触らないので、精算済みの記録にも書ける。
 */

function toStored(comment: TransactionComment) {
  return { ...comment, createdAt: Timestamp.fromDate(new Date(comment.createdAt)) };
}

export async function addComment(params: {
  familyId: string;
  transactionId: string;
  userId: string;
  memberIds: string[];
  text: string;
}): Promise<void> {
  const ref = transactionDoc(params.familyId, params.transactionId);
  await getDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw notFound('記録が見つかりません。');
    const { comments } = toTransaction(snap.id, params.familyId, snap.data() ?? {});
    if (comments.length >= MAX_COMMENTS) {
      throw conflict(`ひとことは1つの記録に${MAX_COMMENTS}個までです。`);
    }
    const comment: TransactionComment = {
      id: randomUUID(),
      userId: params.userId,
      text: params.text,
      createdAt: new Date().toISOString(),
      read: false,
    };
    tx.update(ref, {
      comments: [...comments, comment].map(toStored),
      commentUnreadBy: params.memberIds.filter((id) => id !== params.userId),
    });
  });
  logger.info('ひとことを送りました', {
    userId: params.userId,
    familyId: params.familyId,
    action: 'comment.create',
    // 本文はログに出さない
  });
}

export async function deleteComment(params: {
  familyId: string;
  transactionId: string;
  commentId: string;
  userId: string;
}): Promise<void> {
  const ref = transactionDoc(params.familyId, params.transactionId);
  await getDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw notFound('記録が見つかりません。');
    const { comments, commentUnreadBy } = toTransaction(
      snap.id,
      params.familyId,
      snap.data() ?? {},
    );
    const target = comments.find((comment) => comment.id === params.commentId);
    if (!target) throw notFound('ひとことはもう消されています。');
    if (target.userId !== params.userId) {
      throw forbidden('自分が書いたひとことだけ消せます。');
    }
    const rest = comments.filter((comment) => comment.id !== params.commentId);
    // 相手がまだ読んでいないひとことが残っていなければ、「届いています」を出し続けない
    const stillUnread = rest.some((comment) => comment.userId === params.userId && !comment.read);
    tx.update(ref, {
      comments: rest.map(toStored),
      commentUnreadBy: stillUnread
        ? commentUnreadBy
        : commentUnreadBy.filter((id) => id === params.userId),
    });
  });
}

/** 相手のひとことを読んだことにする。記録が消えていたら何もしない。 */
export async function markCommentsRead(params: {
  familyId: string;
  transactionId: string;
  userId: string;
}): Promise<void> {
  const ref = transactionDoc(params.familyId, params.transactionId);
  await getDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const { comments, commentUnreadBy } = toTransaction(
      snap.id,
      params.familyId,
      snap.data() ?? {},
    );
    if (!commentUnreadBy.includes(params.userId)) return;
    tx.update(ref, {
      comments: comments
        .map((comment) => (comment.userId === params.userId ? comment : { ...comment, read: true }))
        .map(toStored),
      commentUnreadBy: commentUnreadBy.filter((id) => id !== params.userId),
    });
  });
}

/**
 * まだ読んでいないひとことのある記録 (ホーム用)。
 * 条件 1 つなので複合インデックスは要らない。read 回数 = 未読の記録の件数 (無ければ 1)。
 */
export async function listTransactionsWithUnreadComments(params: {
  familyId: string;
  userId: string;
}): Promise<Transaction[]> {
  const snap = await transactionsCol(params.familyId)
    .where('commentUnreadBy', 'array-contains', params.userId)
    .get();
  return sortNewestFirst(
    snap.docs.map((doc) => toTransaction(doc.id, params.familyId, doc.data())),
  );
}
