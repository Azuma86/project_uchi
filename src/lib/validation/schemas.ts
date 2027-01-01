import { z } from 'zod';
import { MAX_COMMENT_LENGTH } from '@/lib/comments';
import { MAX_YEN_AMOUNT } from '@/lib/constants';
import { BURDEN_MODES, CATEGORY_IDS, RECURRING_FREQUENCIES } from '@/lib/types';
import { ALLOWED_STORED_MIME, MAX_BYTES_BY_KIND } from '@/lib/validation/upload';
import { isValidDayKey, isValidMonthKey } from '@/lib/datetime';

/**
 * 入力バリデーション (Zod)。
 *
 * 同じスキーマをクライアントのフォームと Server Action の両方で使う。
 * クライアント側の検証は「体験のため」、サーバー側の検証は「防御のため」。
 * サーバー側を省略すると、fetch や curl で Server Action を直接叩かれた時に
 * 不正なデータが Firestore に入る。
 */

const trimmed = (max: number, message?: string) => z.string().trim().max(max, message);

export const idSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  // Firestore のドキュメント ID として安全な文字だけ許可 (パス・トラバーサル対策)
  .regex(/^[A-Za-z0-9_-]+$/, 'IDの形式が正しくありません。');

// ---------------------------------------------------------------------------
// ペア (招待・プロフィール)
//
// ペア名はユーザーが入力しないので、対応するスキーマも持たない。
// ---------------------------------------------------------------------------

export const inviteCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/, '招待コードは10桁の英数字です。');

export const joinFamilySchema = z.object({
  inviteCode: inviteCodeSchema,
});
export type JoinFamilyInput = z.infer<typeof joinFamilySchema>;

export const updateProfileSchema = z.object({
  displayName: trimmed(30).min(1, '表示名を入力してください。'),
});

const categoryIdSchema = z.enum(CATEGORY_IDS, { error: 'カテゴリを選んでください。' });

/**
 * カテゴリの担当ルール。フォームからは「カテゴリ → 担当者の UID または 'split'」で届く。
 * 担当者がペアのメンバーかどうかは、Server Action でメンバー一覧と照らし合わせる。
 */
export const categoryRuleValueSchema = z.union([z.literal('split'), idSchema]);

export const updateCategoryRulesSchema = z.object({
  familyId: idSchema,
  rules: z.partialRecord(categoryIdSchema, categoryRuleValueSchema),
  /** 記録画面に出すカテゴリ。「その他」は保存時に必ず足す。省略 = 今の表示を変えない */
  visibleCategoryIds: z.array(categoryIdSchema).max(CATEGORY_IDS.length).optional(),
});

// ---------------------------------------------------------------------------
// 支出の記録
// ---------------------------------------------------------------------------

const dateOnly = z
  .string()
  .trim()
  .refine(isValidDayKey, '日付の形式が正しくありません。');

const yenAmount = z
  .number({ error: '金額を入力してください。' })
  .int('金額は1円単位で入力してください。')
  .min(1, '金額は1円以上で入力してください。')
  .max(MAX_YEN_AMOUNT, '金額が大きすぎます。');

export const monthKeySchema = z.string().refine(isValidMonthKey, '年月の形式が正しくありません。');

/**
 * Cloud Storage のパス。
 * サーバーが発行したものだけを受け付けたいので形式を厳密に検証し、
 * さらにサーバー側でペア ID の一致と実物の存在も確認する。
 */
export const storagePathSchema = z
  .string()
  .regex(
    /^families\/[A-Za-z0-9_-]{1,128}\/receipts\/[0-9a-f-]{36}\.(webp|jpg)$/,
    '保存先の形式が正しくありません。',
  );

export const transactionFormSchema = z.object({
  date: dateOnly,
  amount: yenAmount,
  categoryId: categoryIdSchema,
  memo: trimmed(100).optional().default(''),
  paidBy: idSchema,
  burdenMode: z.enum(BURDEN_MODES).default('rule'),
  receiptStoragePath: storagePathSchema.nullable().optional().default(null),
});
export type TransactionFormInput = z.infer<typeof transactionFormSchema>;

/** 固定費の「入力待ち」からの記録。どの固定費の、どの月の分か */
export const recordRecurringSchema = z.object({
  familyId: idSchema,
  transaction: transactionFormSchema,
  recurring: z.object({ id: idSchema, month: monthKeySchema }),
});

export const updateTransactionSchema = z.object({
  familyId: idSchema,
  transactionId: idSchema,
  transaction: transactionFormSchema,
});

export const transactionIdSchema = z.object({
  familyId: idSchema,
  transactionId: idSchema,
});

/** 記録へのひとこと */
export const addCommentSchema = transactionIdSchema.extend({
  text: trimmed(MAX_COMMENT_LENGTH, `ひとことは${MAX_COMMENT_LENGTH}文字までです。`).min(
    1,
    'ひとことを入力してください。',
  ),
});

export const commentIdSchema = transactionIdSchema.extend({
  commentId: idSchema,
});

// ---------------------------------------------------------------------------
// 自分だけの記録
//
// 持ち主の userId はフォームから受け取らない (サーバーのセッションから決める)。
// ---------------------------------------------------------------------------

export const personalExpenseFormSchema = z.object({
  date: dateOnly,
  amount: yenAmount,
  categoryId: categoryIdSchema,
  memo: trimmed(100).optional().default(''),
});

export const updatePersonalExpenseSchema = z.object({
  expenseId: idSchema,
  expense: personalExpenseFormSchema,
});

export const personalExpenseIdSchema = z.object({
  expenseId: idSchema,
});

/** 記録画面が端末で作る ID (UUID)。送り直しても 2 件にならないよう、ドキュメント ID に使う */
const entryIdSchema = z.uuid('IDの形式が正しくありません。');

/** 新しい記録 (src/lib/offline/outbox.ts の OfflineEntry)。/api/entries で受け取る */
export const offlineEntrySchema = transactionFormSchema.extend({
  id: entryIdSchema,
  userId: idSchema,
  familyId: idSchema,
  scope: z.enum(['pair', 'me']),
});

// ---------------------------------------------------------------------------
// 固定費
// ---------------------------------------------------------------------------

export const recurringFormSchema = z
  .object({
    name: trimmed(40).min(1, '名前を入力してください。'),
    categoryId: categoryIdSchema,
    paidBy: idSchema,
    /** 空欄なら「毎回入力する」 */
    amount: yenAmount.nullable(),
    frequency: z.enum(RECURRING_FREQUENCIES),
    dayOfMonth: z
      .number({ error: '引き落とし日を選んでください。' })
      .int()
      .min(1, '引き落とし日は1〜31日で選んでください。')
      .max(31, '引き落とし日は1〜31日で選んでください。'),
    month: z.number().int().min(1).max(12).nullable(),
  })
  .superRefine((value, ctx) => {
    if (value.frequency === 'yearly' && value.month === null) {
      ctx.addIssue({ code: 'custom', path: ['month'], message: '毎年の固定費は月を選んでください。' });
    }
  });
export type RecurringFormInput = z.infer<typeof recurringFormSchema>;

export const createRecurringSchema = z.object({
  familyId: idSchema,
  recurring: recurringFormSchema,
  postThisMonth: z.boolean().default(false),
});

export const updateRecurringSchema = z.object({
  familyId: idSchema,
  recurringId: idSchema,
  recurring: recurringFormSchema,
  active: z.boolean(),
});

export const recurringIdSchema = z.object({
  familyId: idSchema,
  recurringId: idSchema,
});

/** 「今月はなし」 */
export const recurringMonthSchema = z.object({
  familyId: idSchema,
  recurringId: idSchema,
  month: monthKeySchema,
});

// ---------------------------------------------------------------------------
// 精算
// ---------------------------------------------------------------------------

export const settleSchema = z.object({
  familyId: idSchema,
});

export const settlementIdSchema = z.object({
  familyId: idSchema,
  settlementId: idSchema,
});

// ---------------------------------------------------------------------------
// アップロード (レシート)
// ---------------------------------------------------------------------------

/** 署名付きアップロード URL の発行リクエスト */
export const uploadTargetSchema = z
  .object({
    familyId: idSchema,
    kind: z.enum(['receipt']),
    contentType: z.enum(ALLOWED_STORED_MIME),
    byteSize: z.number().int().positive(),
  })
  .superRefine((value, ctx) => {
    const max = MAX_BYTES_BY_KIND[value.kind];
    if (value.byteSize > max) {
      ctx.addIssue({
        code: 'custom',
        path: ['byteSize'],
        message: `ファイルサイズが大きすぎます (上限 ${Math.round(max / 1024 / 1024)}MB)。`,
      });
    }
  });
export type UploadTargetInput = z.infer<typeof uploadTargetSchema>;

// ---------------------------------------------------------------------------
// 認証
// ---------------------------------------------------------------------------

export const sessionLoginSchema = z.object({
  idToken: z.string().min(20).max(4096),
});

export const emailSchema = z.email('メールアドレスの形式が正しくありません。');

export const passwordSchema = z
  .string()
  .min(8, 'パスワードは8文字以上にしてください。')
  .max(128);

export const signUpSchema = z.object({
  displayName: trimmed(30).min(1, '表示名を入力してください。'),
  email: emailSchema,
  password: passwordSchema,
});

export const signInSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
});
