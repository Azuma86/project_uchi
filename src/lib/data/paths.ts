import 'server-only';
import { getDb } from '@/lib/firebase/admin';

/**
 * Firestore のコレクション参照を 1 箇所にまとめる。
 * パスを文字列で散らかさないことで、ペアのスコープの付け忘れを防ぐ。
 *
 * データモデル (詳細な設計理由は docs/couple-money-design.md を参照):
 *
 *   users/{userId}                                  ... ペアをまたぐユーザー情報
 *   users/{userId}/personalExpenses/{expenseId}     ... 自分だけの記録 (相手は読めない)
 *   inviteCodes/{code}                              ... 招待コード -> familyId の逆引き
 *   families/{familyId}                             ... ペア (カテゴリの担当ルールを含む)
 *   families/{familyId}/members/{userId}            ... doc ID = Firebase UID (最大 2 人)
 *   families/{familyId}/transactions/{transactionId}... 支出の記録
 *   families/{familyId}/recurring/{recurringId}     ... 固定費
 *   families/{familyId}/settlements/{settlementId}  ... 精算の記録
 *
 * ペアのデータをすべて families/{familyId} のサブコレクションに置くのが要点。
 * こうすると Security Rules で
 *   match /families/{familyId}/{document=**}
 * のように「ペア単位」でまとめて守れる。
 */

export const db = () => getDb();

export const usersCol = () => getDb().collection('users');
export const userDoc = (userId: string) => usersCol().doc(userId);

export const inviteCodesCol = () => getDb().collection('inviteCodes');
export const inviteCodeDoc = (code: string) => inviteCodesCol().doc(code);

export const familiesCol = () => getDb().collection('families');
export const familyDoc = (familyId: string) => familiesCol().doc(familyId);

export const membersCol = (familyId: string) => familyDoc(familyId).collection('members');
export const memberDoc = (familyId: string, userId: string) => membersCol(familyId).doc(userId);

export const transactionsCol = (familyId: string) => familyDoc(familyId).collection('transactions');
export const transactionDoc = (familyId: string, transactionId: string) =>
  transactionsCol(familyId).doc(transactionId);

export const recurringCol = (familyId: string) => familyDoc(familyId).collection('recurring');
export const recurringDoc = (familyId: string, recurringId: string) =>
  recurringCol(familyId).doc(recurringId);

export const settlementsCol = (familyId: string) => familyDoc(familyId).collection('settlements');
export const settlementDoc = (familyId: string, settlementId: string) =>
  settlementsCol(familyId).doc(settlementId);

/** 自分だけの記録。持ち主の userId はサーバーのセッションから渡す (クライアントの値を使わない) */
export const personalExpensesCol = (userId: string) =>
  userDoc(userId).collection('personalExpenses');
export const personalExpenseDoc = (userId: string, expenseId: string) =>
  personalExpensesCol(userId).doc(expenseId);
