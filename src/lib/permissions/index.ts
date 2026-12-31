import type { Transaction } from '@/lib/types';
import { conflict, forbidden } from '@/lib/errors';

/**
 * 権限判定ロジック (純粋関数)。
 *
 * ここに集約する理由:
 *   1. UI (ボタンを出すか) とサーバー (実際に許可するか) で同じ判定を使うため。
 *      UI だけで隠しても Server Action を直接叩かれれば意味がないので、
 *      サーバー側でも必ずこの関数を通す。
 *   2. テストしやすくするため。
 *
 * ふたりは対等なので、管理者/メンバーのような権限の差は持たない。
 * 「ペアのメンバーかどうか」は src/lib/auth/session.ts の requireFamilyAccess と
 * Firestore Security Rules が判定する。ここで判定するのは記録の状態による制限だけ。
 *
 * 3 層で守る:
 *   - Security Rules  : クライアント SDK からの直接アクセスを DB 側で遮断
 *   - Server Action   : ペアの所属とこの permissions の判定
 *   - UI              : そもそもボタンを出さない (利便性のためであり防御ではない)
 */

/**
 * 記録を変更・削除できるか。
 * 精算済みの記録を変えると、精算した金額と記録が食い違ってしまうので禁止する。
 * 変えたいときは精算を取り消してから変える。
 */
export function canModifyTransaction(tx: Pick<Transaction, 'settleStatus'>): boolean {
  return tx.settleStatus !== 'settled';
}

/**
 * 「おごり」にできるか (払った人が全額持つように変える)。
 * 立て替えてもらった側が「おごり」にするのは筋が違うので、払った本人だけに出す。
 */
export function canTreat(params: {
  userId: string;
  tx: Pick<Transaction, 'paidBy' | 'advance' | 'settleStatus'>;
}): boolean {
  return (
    params.tx.paidBy === params.userId &&
    params.tx.advance > 0 &&
    params.tx.settleStatus === 'open'
  );
}

/** 「取り消す」を受け付ける時間。お知らせは数秒で消えるが、通信が遅いときのために余裕を持たせる */
export const UNDO_CREATE_WINDOW_MS = 15 * 60 * 1000;

/**
 * 記録した直後の「取り消す」ができるか確かめる。
 * 自分が記録したばかりのものだけを対象にし、古い記録や相手の記録は詳細画面の削除に任せる。
 */
export function assertCanUndoCreate(params: {
  userId: string;
  record: Pick<Transaction, 'createdBy' | 'createdAt' | 'settleStatus'>;
  now: Date;
}): void {
  if (params.record.createdBy !== params.userId) {
    throw forbidden('自分が記録したものだけ取り消せます。');
  }
  assertCanModifyTransaction(params.record);
  if (params.now.getTime() - Date.parse(params.record.createdAt) > UNDO_CREATE_WINDOW_MS) {
    throw conflict('時間がたったため取り消せません。記録の詳細から削除してください。');
  }
}

export function assertCanModifyTransaction(tx: Pick<Transaction, 'settleStatus'>): void {
  if (!canModifyTransaction(tx)) {
    throw conflict('精算済みの記録は変更できません。精算を取り消してから変更してください。');
  }
}
