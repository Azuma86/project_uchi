import {
  ALWAYS_VISIBLE_CATEGORY_ID,
  CATEGORY_IDS,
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
