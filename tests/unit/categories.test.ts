import { describe, expect, it } from 'vitest';
import {
  breakableCategoryLabel,
  normalizeVisibleCategoryIds,
  pickableCategoryIds,
} from '@/lib/categories';
import { CATEGORY_IDS, CATEGORY_EMOJI, CATEGORY_LABEL, DEFAULT_VISIBLE_CATEGORY_IDS } from '@/lib/types';

describe('カテゴリの一覧', () => {
  it('すべてのカテゴリに名前と絵文字がある', () => {
    for (const id of CATEGORY_IDS) {
      expect(CATEGORY_LABEL[id]).toBeTruthy();
      expect(CATEGORY_EMOJI[id]).toBeTruthy();
    }
  });

  it('既定で表示するのは最初からあった 12 個で、「その他」を含む', () => {
    expect(DEFAULT_VISIBLE_CATEGORY_IDS).toHaveLength(12);
    expect(DEFAULT_VISIBLE_CATEGORY_IDS).toContain('other');
  });
});

describe('表示するカテゴリ', () => {
  it('まだ選んでいないペアには既定の 12 個を出す', () => {
    expect(normalizeVisibleCategoryIds(undefined)).toEqual(DEFAULT_VISIBLE_CATEGORY_IDS);
    expect(normalizeVisibleCategoryIds('food')).toEqual(DEFAULT_VISIBLE_CATEGORY_IDS);
  });

  it('記録画面の順に並べ直し、「その他」を必ず足す', () => {
    expect(normalizeVisibleCategoryIds(['travel', 'food'])).toEqual(['food', 'travel', 'other']);
  });

  it('空にしても「その他」だけは残る', () => {
    expect(normalizeVisibleCategoryIds([])).toEqual(['other']);
  });

  it('知らない ID と重複は捨てる', () => {
    expect(normalizeVisibleCategoryIds(['food', 'casino', 'food', 3, null])).toEqual([
      'food',
      'other',
    ]);
  });
});

describe('記録画面に並べるカテゴリ', () => {
  const visible = normalizeVisibleCategoryIds(['food', 'travel']);

  it('今のカテゴリが表示中なら、表示中のものだけ', () => {
    expect(pickableCategoryIds(visible, 'food')).toEqual(['food', 'travel', 'other']);
    expect(pickableCategoryIds(visible, null)).toEqual(['food', 'travel', 'other']);
  });

  it('編集中の記録のカテゴリが非表示でも、元の順の位置に並べる', () => {
    expect(pickableCategoryIds(visible, 'rent')).toEqual(['food', 'rent', 'travel', 'other']);
  });
});

describe('狭い枠に出すカテゴリ名', () => {
  it('「・」の後ろにだけ折り返せる位置を入れる', () => {
    expect(breakableCategoryLabel('dining')).toBe('外食・​デート');
    expect(breakableCategoryLabel('food')).toBe('食費');
  });
});
