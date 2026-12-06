import 'server-only';
import { cache } from 'react';
import { getFamily, listMembers } from '@/lib/data/families';
import { notFound } from '@/lib/errors';
import type { CategoryId, CategoryRules, Family, FamilyMember } from '@/lib/types';

/**
 * ペアの情報 (担当ルール + ふたりのメンバー) をまとめて読む。
 *
 * ほぼすべての画面と Server Action が「担当ルール」と「メンバー」を必要とするので、
 * React の cache() で 1 リクエスト内の重複読み取りを防ぐ。
 * read 回数: families/{id} (1) + members (最大 2) = 最大 3。
 */
export type Household = {
  family: Family;
  members: FamilyMember[];
  memberIds: string[];
  rules: CategoryRules;
  /** 記録画面に出すカテゴリ */
  visibleCategoryIds: CategoryId[];
};

export const getHousehold = cache(async (familyId: string): Promise<Household> => {
  const [family, members] = await Promise.all([getFamily(familyId), listMembers(familyId)]);
  if (!family) throw notFound('ペアが見つかりません。');
  return {
    family,
    members,
    memberIds: members.map((member) => member.userId),
    rules: family.categoryRules,
    visibleCategoryIds: family.visibleCategoryIds,
  };
});
