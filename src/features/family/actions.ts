'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getCurrentUser, getUserProfile, requireFamilyAccess } from '@/lib/auth/session';
import {
  createFamily,
  ensureUserProfile,
  joinFamilyByInviteCode,
  leaveFamily,
  listMembers,
  regenerateInviteCode,
  updateCategorySettings,
  updateDisplayName,
} from '@/lib/data/families';
import { getHousehold } from '@/lib/data/household';
import {
  joinFamilySchema,
  updateCategoryRulesSchema,
  updateProfileSchema,
} from '@/lib/validation/schemas';
import { normalizeInviteCode } from '@/lib/data/invite-code';
import { field, toFormState, type FormState } from '@/lib/actions';
import { conflict, invalidInput, unauthenticated } from '@/lib/errors';
import { notifySafely } from '@/lib/notifications';
import { logger } from '@/lib/logging/logger';
import { CATEGORY_IDS, PAIR_MAX_MEMBERS, type CategoryId, type CategoryRule } from '@/lib/types';

/**
 * ペアまわりの Server Action。
 *
 * すべての操作で必ず
 *   1. ログイン確認 (getCurrentUser / requireFamilyAccess)
 *   2. familyId が本人の所属ペアかの確認
 *   3. 入力バリデーション (Zod)
 * を行う。クライアントの UI 状態は一切信用しない。
 */

/**
 * ペアの名前。ユーザーには設定させないので自動で付ける。
 * (画面には出さない。ログや管理用に見分けられればよい)
 */
function defaultPairName(displayName: string): string {
  return `${displayName}のペア`;
}

async function currentUserOrThrow() {
  const user = await getCurrentUser();
  if (!user) throw unauthenticated();
  return user;
}

function profileFromToken(user: Awaited<ReturnType<typeof currentUserOrThrow>>) {
  return {
    userId: user.uid,
    displayName:
      (typeof user.name === 'string' && user.name) || user.email?.split('@')[0] || 'メンバー',
    email: user.email ?? null,
    photoUrl: typeof user.picture === 'string' ? user.picture : null,
  };
}

export async function createFamilyAction(
  _prev: FormState,
  _formData: FormData,
): Promise<FormState> {
  try {
    const user = await currentUserOrThrow();
    const profile = await ensureUserProfile(profileFromToken(user));
    await createFamily({
      userId: user.uid,
      displayName: profile.displayName,
      photoUrl: profile.photoUrl,
      name: defaultPairName(profile.displayName),
    });
  } catch (error) {
    return toFormState(error, { action: 'family.create' });
  }

  revalidatePath('/', 'layout');
  redirect('/home');
}

export async function joinFamilyAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    const user = await currentUserOrThrow();
    const parsed = joinFamilySchema.safeParse({
      inviteCode: normalizeInviteCode(field(formData, 'inviteCode')),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? '招待コードを確認してください。' };
    }

    const profile = await ensureUserProfile(profileFromToken(user));
    const { familyId } = await joinFamilyByInviteCode({
      userId: user.uid,
      displayName: profile.displayName,
      photoUrl: profile.photoUrl,
      code: parsed.data.inviteCode,
    });

    logger.info('ペアに参加しました', {
      userId: user.uid,
      familyId,
      action: 'family.join',
    });

    const members = await listMembers(familyId);
    await notifySafely({
      type: 'family.member_joined',
      familyId,
      recipients: members
        .filter((member) => member.userId !== user.uid)
        .map((member) => ({ userId: member.userId })),
      title: 'パートナーが参加しました',
      body: `${profile.displayName} さんが参加しました。カテゴリの担当を決めましょう。`,
      path: '/settings/categories',
    });
  } catch (error) {
    return toFormState(error, { action: 'family.join' });
  }

  revalidatePath('/', 'layout');
  redirect('/home');
}

/** 招待コードの再発行。ふたりそろったあとは発行しない (3 人目を招けないため)。 */
export async function regenerateInviteCodeAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  try {
    const familyId = field(formData, 'familyId');
    const session = await requireFamilyAccess(familyId);
    const household = await getHousehold(session.familyId);
    if (household.members.length >= PAIR_MAX_MEMBERS) {
      throw conflict('すでにふたりそろっているので、招待コードは発行できません。');
    }
    const info = await regenerateInviteCode({ familyId, userId: session.userId });
    revalidatePath('/settings');
    revalidatePath('/home');
    return { success: '招待コードを発行しました。', data: { code: info.code } };
  } catch (error) {
    return toFormState(error, { action: 'family.invite_code.regenerate' });
  }
}

/**
 * カテゴリの担当と、記録画面に出すカテゴリを保存する。
 * フォームからは rule_{カテゴリ} = 担当者の UID または 'split'、
 * 表示するカテゴリは visible = カテゴリ ID (複数) で届く。
 */
export async function updateCategoryRulesAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  try {
    const rawRules: Record<string, string> = {};
    for (const id of CATEGORY_IDS) {
      const value = field(formData, `rule_${id}`);
      if (value) rawRules[id] = value;
    }
    const parsed = updateCategoryRulesSchema.safeParse({
      familyId: field(formData, 'familyId'),
      rules: rawRules,
      // 届かなかったときは undefined (= 今の表示を変えない)。本物のフォームは「その他」を必ず送る
      visibleCategoryIds: formData.has('visible')
        ? formData.getAll('visible').filter((value) => typeof value === 'string')
        : undefined,
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? '入力内容を確認してください。' };
    }

    const session = await requireFamilyAccess(parsed.data.familyId);
    const household = await getHousehold(session.familyId);

    const rules: Partial<Record<CategoryId, CategoryRule>> = {};
    for (const [categoryId, value] of Object.entries(parsed.data.rules)) {
      if (!value) continue;
      if (value === 'split') {
        rules[categoryId as CategoryId] = { type: 'split' };
        continue;
      }
      // 担当者はペアのメンバーでなければならない (他人の UID を担当にできない)
      if (!household.memberIds.includes(value)) {
        throw invalidInput('担当者を選び直してください。');
      }
      rules[categoryId as CategoryId] = { type: 'owner', userId: value };
    }

    await updateCategorySettings({
      familyId: session.familyId,
      userId: session.userId,
      rules,
      // 「その他」を足して並べ直すのはデータ層 (normalizeVisibleCategoryIds) で必ず行う
      visibleCategoryIds: parsed.data.visibleCategoryIds ?? household.visibleCategoryIds,
    });
    revalidatePath('/', 'layout');
    return { success: '保存しました。これからの記録に使われます。' };
  } catch (error) {
    return toFormState(error, { action: 'family.category_rules.update' });
  }
}

export async function updateProfileAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    const user = await currentUserOrThrow();
    const parsed = updateProfileSchema.safeParse({ displayName: field(formData, 'displayName') });
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? '入力内容を確認してください。' };
    }
    const profile = await getUserProfile(user.uid);
    await updateDisplayName({
      userId: user.uid,
      familyIds: profile?.familyIds ?? [],
      displayName: parsed.data.displayName,
    });
    revalidatePath('/', 'layout');
    return { success: '表示名を変更しました。' };
  } catch (error) {
    return toFormState(error, { action: 'user.update_profile' });
  }
}

/** ペアから自分が抜ける。これまでの記録は残る。 */
export async function leaveFamilyAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    const familyId = field(formData, 'familyId');
    const session = await requireFamilyAccess(familyId);
    await leaveFamily({ familyId, userId: session.userId });
  } catch (error) {
    return toFormState(error, { action: 'family.leave' });
  }
  revalidatePath('/', 'layout');
  redirect('/onboarding');
}
