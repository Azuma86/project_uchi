import {
  ALWAYS_VISIBLE_CATEGORY_ID,
  CATEGORY_IDS,
  CATEGORY_LABEL,
  DEFAULT_VISIBLE_CATEGORY_IDS,
  type CategoryId,
} from '@/lib/types';

export function isCategoryId(value: unknown): value is CategoryId {
  return typeof value === 'string' && (CATEGORY_IDS as readonly string[]).includes(value);
}

/**
 * 表示するカテゴリを整える (保存時と読み込み時の両方で使う)。
 * - まだ選んでいない (配列でない) ペアには既定の 12 個を出す
 * - 知らない ID と重複を捨てる
 * - 「その他」を必ず含める (選べるカテゴリが 1 つもない状態にしない)
 * - 並びは CATEGORY_IDS の順 (記録画面のボタンの順) にそろえる
 */
export function normalizeVisibleCategoryIds(value: unknown): CategoryId[] {
  if (!Array.isArray(value)) return [...DEFAULT_VISIBLE_CATEGORY_IDS];
  const picked = new Set<CategoryId>(value.filter(isCategoryId));
  picked.add(ALWAYS_VISIBLE_CATEGORY_ID);
  return CATEGORY_IDS.filter((id) => picked.has(id));
}

/**
 * 記録画面・固定費フォームに並べるカテゴリ。
 * 編集中の記録のカテゴリが非表示になっていても、選んだ状態が見えるよう並べる。
 */
export function pickableCategoryIds(
  visibleCategoryIds: readonly CategoryId[],
  current?: CategoryId | null,
): CategoryId[] {
  if (!current || visibleCategoryIds.includes(current)) return [...visibleCategoryIds];
  return CATEGORY_IDS.filter((id) => id === current || visibleCategoryIds.includes(id));
}

/**
 * 狭い枠に出すカテゴリ名。「外食・デート」が「デー／ト」で切れないよう、
 * 「・」の後ろにだけ折り返せる位置 (ゼロ幅スペース) を入れる。
 * 表示する要素には [word-break:keep-all] を付けて、ほかの位置では折り返さないようにする。
 */
export function breakableCategoryLabel(id: CategoryId): string {
  return CATEGORY_LABEL[id].replace(/・/g, '・\u200b');
}

/** カレンダーのマス目 (スマホで 3〜4 文字) に入る短い名前。無いものは CATEGORY_LABEL のまま使う */
const SHORT_LABEL: Partial<Record<CategoryId, string>> = {
  dining: '外食',
  transport: '交通',
  furniture: '家具',
  clothing: '服',
  hobby: '趣味',
  gift: '交際',
  education: '勉強',
  tax: '税金',
};

export function shortCategoryLabel(id: CategoryId): string {
  return SHORT_LABEL[id] ?? CATEGORY_LABEL[id];
}
