/**
 * 通知の抽象化。
 *
 * 初期版では実際には送信しない (ConsoleNotificationService)。
 * 将来 LINE Messaging API / Web Push を足すときに、
 * 呼び出し側 (Server Action) を一切変更しなくて済むようにインターフェースを切る。
 */

export type NotificationType =
  | 'transaction.created' // パートナーが記録した -> もう一方へ
  | 'transaction.commented' // 記録にひとことを書いた -> もう一方へ
  | 'settlement.created' // 精算した -> もう一方へ
  | 'settlement.undone' // 精算を取り消した -> もう一方へ
  | 'recurring.amount_needed' // 金額が毎回変わる固定費の入力依頼 (フェーズ 2)
  | 'family.member_joined'; // パートナーが参加した -> 作った人へ

export type NotificationRecipient = {
  userId: string;
  /** 将来 LINE 連携したときに使う (users/{uid}.lineUserId) */
  lineUserId?: string | null;
};

export type NotificationInput = {
  type: NotificationType;
  familyId: string;
  recipients: NotificationRecipient[];
  title: string;
  body: string;
  /** アプリ内の該当画面への相対パス */
  path?: string;
};

export interface NotificationService {
  send(input: NotificationInput): Promise<void>;
}
