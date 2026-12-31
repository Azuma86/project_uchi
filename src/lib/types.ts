/**
 * アプリ全体で共有するドメイン型。
 *
 * 重要: ここで定義する型は「Server Component から Client Component へ渡せる」
 * ことを前提にしている。Firestore の Timestamp 型はそのままクライアントへ
 * 渡せないため、境界を越える型では日時を ISO 8601 文字列 (UTC) で表現する。
 * Firestore ↔ ISO 文字列の変換は src/lib/data/ の各リポジトリが担当する。
 *
 * 用語:
 *   ペア (pair)   … ふたりのグループ。Firestore 上は families/{familyId}。
 *                    コレクション名は Security Rules・Storage のパス・テストを
 *                    流用するため据え置き、画面上の言葉だけを変えている。
 *   担当 (owner)  … そのカテゴリの支出を負担する人。
 *   立替 (advance)… 担当でない人が払った分。精算で清算する。
 */

/** ふたりを見分ける色。参加順に割り当て、あとから変わらないように保存する。 */
export const MEMBER_COLORS = ['blue', 'coral'] as const;
export type MemberColor = (typeof MEMBER_COLORS)[number];

/** ペアの上限人数。カップル・夫婦向けなので 2 人に固定する。 */
export const PAIR_MAX_MEMBERS = 2;

/** users/{userId} — ペアをまたぐユーザー本人の情報 */
export type UserProfile = {
  id: string;
  displayName: string;
  email: string | null;
  photoUrl: string | null;
  /** 所属しているペア ID の一覧 (ログイン直後の解決を 1 read で済ませるため) */
  familyIds: string[];
  /** 最後に開いていたペア */
  lastActiveFamilyId: string | null;
  createdAt: string;
  updatedAt: string;
};

// ---------------------------------------------------------------------------
// カテゴリと担当
// ---------------------------------------------------------------------------

/**
 * カテゴリ。並び順は記録画面のボタンの並びと同じ。
 * 記録画面に出すのは、ペアが選んだもの (Family.visibleCategoryIds) だけ。
 * 一覧から外したカテゴリが保存済みデータに残っていても、
 * 読み込み時に 'other' へ丸められる (src/lib/data/transactions.ts)。
 */
export const CATEGORY_IDS = [
  'food',
  'daily',
  'dining',
  'rent',
  'utilities',
  'telecom',
  'subscription',
  'insurance',
  'transport',
  'furniture',
  'medical',
  'clothing',
  'hobby',
  'travel',
  'gift',
  'pet',
  'kids',
  'education',
  'tax',
  'other',
] as const;
export type CategoryId = (typeof CATEGORY_IDS)[number];

export const CATEGORY_LABEL: Record<CategoryId, string> = {
  food: '食費',
  daily: '日用品',
  dining: '外食・デート',
  rent: '家賃',
  utilities: '光熱費',
  telecom: '通信',
  subscription: 'サブスク',
  insurance: '保険',
  transport: '交通・車',
  furniture: '家具・家電',
  medical: '医療',
  clothing: '服・美容',
  hobby: '趣味・娯楽',
  travel: '旅行',
  gift: '交際費',
  pet: 'ペット',
  kids: '子ども',
  education: '勉強・本',
  tax: '税金・年金',
  other: 'その他',
};

export const CATEGORY_EMOJI: Record<CategoryId, string> = {
  food: '🍚',
  daily: '🧺',
  dining: '🍽',
  rent: '🏠',
  utilities: '💡',
  telecom: '📶',
  subscription: '📺',
  insurance: '🛡',
  transport: '🚗',
  furniture: '🛋',
  medical: '💊',
  clothing: '👕',
  hobby: '🎮',
  travel: '✈️',
  gift: '🎁',
  pet: '🐾',
  kids: '🧸',
  education: '📚',
  tax: '🧾',
  other: '📦',
};

/**
 * 表示するカテゴリをまだ選んでいないペアに出すもの (最初からあった 12 個)。
 * 後から足したカテゴリは、ペアが設定で選ぶまで記録画面に出さない。
 */
export const DEFAULT_VISIBLE_CATEGORY_IDS: readonly CategoryId[] = [
  'food',
  'daily',
  'dining',
  'rent',
  'utilities',
  'telecom',
  'subscription',
  'insurance',
  'transport',
  'furniture',
  'medical',
  'other',
];

/** 選べるカテゴリが 1 つもない状態にならないよう、常に表示するカテゴリ */
export const ALWAYS_VISIBLE_CATEGORY_ID: CategoryId = 'other';

/**
 * カテゴリごとの負担ルール。
 *   owner … 担当者が全額を負担する (項目担当型の基本)
 *   split … ふたりで折半する (外食・旅行などの逃げ道)
 */
export type CategoryRule = { type: 'owner'; userId: string } | { type: 'split' };
export type CategoryRules = Partial<Record<CategoryId, CategoryRule>>;

/** ルールが未設定のカテゴリの既定値。担当が決まるまでは折半で記録しておく。 */
export const DEFAULT_CATEGORY_RULE: CategoryRule = { type: 'split' };

// ---------------------------------------------------------------------------
// ペア
// ---------------------------------------------------------------------------

/** families/{familyId} */
export type Family = {
  id: string;
  name: string;
  createdBy: string;
  memberCount: number;
  categoryRules: CategoryRules;
  /** 記録画面に出すカテゴリ (CATEGORY_IDS の順。'other' を必ず含む) */
  visibleCategoryIds: CategoryId[];
  createdAt: string;
  updatedAt: string;
};

/** families/{familyId}/members/{userId} — ドキュメント ID は Firebase UID */
export type FamilyMember = {
  userId: string;
  displayName: string;
  photoUrl: string | null;
  color: MemberColor;
  joinedAt: string;
};

// ---------------------------------------------------------------------------
// 支出の記録
// ---------------------------------------------------------------------------

/**
 * 1 件の支出を誰が負担するか。
 *   rule  … カテゴリのルールどおり (ふだんはこれ)
 *   payer … 払った人が全額持つ (「おごり」)
 *   other … 払っていない方が全額持つ (相手の物を代わりに買った)
 *   split … 今回だけ折半
 */
export const BURDEN_MODES = ['rule', 'payer', 'other', 'split'] as const;
export type BurdenMode = (typeof BURDEN_MODES)[number];

/**
 * 精算の状態。
 *   none    … 立替が無い (払った人 = 負担した人)
 *   open    … 立替があり、まだ精算していない
 *   settled … 精算済み。金額などは変更できない (精算を取り消せば変更できる)
 *
 * 「未精算の立替」を等価条件 1 つ (settleStatus == 'open') で引けるように、
 * 立替の有無と精算済みかどうかを 1 つのフィールドにまとめている。
 */
export const SETTLE_STATUSES = ['none', 'open', 'settled'] as const;
export type SettleStatus = (typeof SETTLE_STATUSES)[number];

/** 記録へのひとこと。記録のドキュメントの中に配列で持つ */
export type TransactionComment = {
  id: string;
  userId: string;
  text: string;
  createdAt: string;
  /** 相手が読んだか */
  read: boolean;
};

/** families/{familyId}/transactions/{transactionId} */
export type Transaction = {
  id: string;
  familyId: string;
  /** 支払った日 (日単位。UTC ISO 8601 で、JST のその日の 00:00 を指す) */
  date: string;
  /** 集計クエリ用の年月キー ("2026-12")。JST で書き込み時に確定する。 */
  yearMonth: string;
  /** 日本円。小数を持たないので整数で保存する。 */
  amount: number;
  categoryId: CategoryId;
  /** 店名・メモ (任意) */
  memo: string;
  paidBy: string;
  burdenMode: BurdenMode;
  /**
   * 各人の負担額 (円)。合計は amount と一致する。
   * 書き込み時に確定させるので、あとで担当を変えても過去の記録は変わらない。
   */
  shares: Record<string, number>;
  /** 立替額 = amount − shares[paidBy]。払っていない方が払った人に返す額。 */
  advance: number;
  settleStatus: SettleStatus;
  settlementId: string | null;
  /** 固定費から作られた記録なら、その固定費の ID */
  recurringId: string | null;
  receiptStoragePath: string | null;
  /** ひとこと (古い順) */
  comments: TransactionComment[];
  /** 相手のひとことをまだ読んでいない人 */
  commentUnreadBy: string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

/**
 * users/{userId}/personalExpenses/{expenseId}
 * 自分だけが見られる支出の記録。ペアに属さないので、ペアを抜けても残る。
 * 負担の計算・立替・精算はない。
 */
export type PersonalExpense = {
  id: string;
  /** 支払った日 (日単位。UTC ISO 8601 で、JST のその日の 00:00 を指す) */
  date: string;
  /** 集計クエリ用の年月キー ("2026-12")。JST で書き込み時に確定する。 */
  yearMonth: string;
  amount: number;
  categoryId: CategoryId;
  memo: string;
  createdAt: string;
  updatedAt: string;
};

// ---------------------------------------------------------------------------
// 固定費
// ---------------------------------------------------------------------------

export const RECURRING_FREQUENCIES = ['monthly', 'yearly'] as const;
export type RecurringFrequency = (typeof RECURRING_FREQUENCIES)[number];

export const RECURRING_FREQUENCY_LABEL: Record<RecurringFrequency, string> = {
  monthly: '毎月',
  yearly: '毎年',
};

/** families/{familyId}/recurring/{recurringId} */
export type RecurringItem = {
  id: string;
  familyId: string;
  name: string;
  categoryId: CategoryId;
  paidBy: string;
  /** null なら「毎回金額を入力する」(電気代など、月によって金額が変わるもの) */
  amount: number | null;
  frequency: RecurringFrequency;
  /** 引き落とし日 (1〜31)。その月に無い日 (2/30 など) は月末として扱う。 */
  dayOfMonth: number;
  /** frequency が yearly のときの月 (1〜12) */
  month: number | null;
  active: boolean;
  /**
   * 最後に記録した年月 ("2026-12")。
   * 自動記録の二重登録を防ぎ、記録を消したときに作り直さないために使う。
   */
  lastPostedMonth: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

// ---------------------------------------------------------------------------
// 精算
// ---------------------------------------------------------------------------

/** families/{familyId}/settlements/{settlementId} */
export type Settlement = {
  id: string;
  familyId: string;
  /** 払った人 (立替を返した人) */
  fromUserId: string;
  /** 受け取った人 */
  toUserId: string;
  amount: number;
  transactionIds: string[];
  settledAt: string;
  createdBy: string;
};

/** ログイン中ユーザーと「今見ているペア」をまとめたもの */
export type SessionContext = {
  userId: string;
  displayName: string;
  email: string | null;
  photoUrl: string | null;
  familyId: string;
  familyName: string;
};
