import 'server-only';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getDb } from '@/lib/firebase/admin';
import {
  familyDoc,
  inviteCodeDoc,
  memberDoc,
  membersCol,
  userDoc,
} from '@/lib/data/paths';
import { conflict, invalidInput, notFound } from '@/lib/errors';
import { num, str, strOrNull, tsToIso } from '@/lib/firebase/converters';
import {
  CATEGORY_IDS,
  MEMBER_COLORS,
  PAIR_MAX_MEMBERS,
  type CategoryId,
  type CategoryRule,
  type CategoryRules,
  type Family,
  type FamilyMember,
  type MemberColor,
  type UserProfile,
} from '@/lib/types';
import { INVITE_CODE_TTL_MS, generateInviteCode } from '@/lib/data/invite-code';
import { normalizeVisibleCategoryIds } from '@/lib/categories';
import { logger } from '@/lib/logging/logger';

/**
 * ペア (Firestore 上は families) とメンバー管理。
 *
 * - ペアは最大 2 人。3 人目は招待コードがあっても参加できない。
 * - ふたりは対等なので、管理者/メンバーのような権限の差は持たない。
 * - カテゴリごとの担当ルールはペアのドキュメントに持たせる。
 *   ログイン確認のときにこのドキュメントは読んでいるので、追加の read が要らない。
 */

export type InviteCodeInfo = {
  code: string;
  familyId: string;
  expiresAt: string;
  createdBy: string;
  createdAt: string;
};

/** ログイン直後に users/{uid} が無ければ作る */
export async function ensureUserProfile(params: {
  userId: string;
  displayName: string;
  email: string | null;
  photoUrl: string | null;
}): Promise<UserProfile> {
  const ref = userDoc(params.userId);
  const snap = await ref.get();

  if (!snap.exists) {
    const now = FieldValue.serverTimestamp();
    await ref.set({
      displayName: params.displayName,
      email: params.email,
      photoUrl: params.photoUrl,
      familyIds: [],
      lastActiveFamilyId: null,
      createdAt: now,
      updatedAt: now,
    });
    logger.info('ユーザープロフィールを作成しました', {
      userId: params.userId,
      action: 'user.create',
    });
    return {
      id: params.userId,
      displayName: params.displayName,
      email: params.email,
      photoUrl: params.photoUrl,
      familyIds: [],
      lastActiveFamilyId: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }

  const data = snap.data() ?? {};
  // Google ログインで写真や名前が更新された場合だけ書き込む (無駄な write を避ける)
  const patch: Record<string, unknown> = {};
  if (params.email && data.email !== params.email) patch.email = params.email;
  if (params.photoUrl && data.photoUrl !== params.photoUrl) patch.photoUrl = params.photoUrl;
  if (Object.keys(patch).length > 0) {
    patch.updatedAt = FieldValue.serverTimestamp();
    await ref.update(patch);
  }

  return {
    id: snap.id,
    displayName: str(data.displayName, params.displayName),
    email: strOrNull(patch.email ?? data.email),
    photoUrl: strOrNull(patch.photoUrl ?? data.photoUrl),
    familyIds: Array.isArray(data.familyIds) ? (data.familyIds as string[]) : [],
    lastActiveFamilyId: strOrNull(data.lastActiveFamilyId),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

/**
 * ペアを作成する。作成者には 1 色目を割り当てる。
 *
 * batch で 4 つの書き込みを 1 回のアトミック操作にまとめている。
 * 途中で失敗して「ペアはあるがメンバーがいない」状態になるのを防ぐため。
 */
export async function createFamily(params: {
  userId: string;
  displayName: string;
  photoUrl: string | null;
  name: string;
}): Promise<{ familyId: string; inviteCode: string }> {
  const db = getDb();
  const familyRef = familyDoc(db.collection('families').doc().id);
  const code = generateInviteCode();
  const now = FieldValue.serverTimestamp();
  const expiresAt = Timestamp.fromMillis(Date.now() + INVITE_CODE_TTL_MS);

  const batch = db.batch();

  batch.set(familyRef, {
    name: params.name,
    createdBy: params.userId,
    inviteCode: code,
    inviteCodeExpiresAt: expiresAt,
    memberCount: 1,
    // 担当はパートナーが参加してから決めるので、最初は空 (= すべて折半)
    categoryRules: {},
    createdAt: now,
    updatedAt: now,
  });

  batch.set(memberDoc(familyRef.id, params.userId), {
    userId: params.userId,
    displayName: params.displayName,
    photoUrl: params.photoUrl,
    color: MEMBER_COLORS[0] satisfies MemberColor,
    joinedAt: now,
  });

  batch.set(inviteCodeDoc(code), {
    familyId: familyRef.id,
    createdBy: params.userId,
    createdAt: now,
    expiresAt,
  });

  batch.set(
    userDoc(params.userId),
    {
      familyIds: FieldValue.arrayUnion(familyRef.id),
      lastActiveFamilyId: familyRef.id,
      updatedAt: now,
    },
    { merge: true },
  );

  await batch.commit();

  logger.info('ペアを作成しました', {
    userId: params.userId,
    familyId: familyRef.id,
    action: 'family.create',
  });

  return { familyId: familyRef.id, inviteCode: code };
}

/**
 * 招待コードでペアに参加する。
 *
 * transaction を使う理由:
 *   - 「コードの有効性確認」と「メンバー追加」の間にコードが無効化されるかもしれない
 *   - ふたりが同時に参加しようとしても、3 人目が入らないようにする
 *     (メンバー一覧を transaction 内で読むので、同時に書き込むと片方がやり直しになり、
 *      やり直したときに 2 人そろっていることに気づいて断られる)
 */
export async function joinFamilyByInviteCode(params: {
  userId: string;
  displayName: string;
  photoUrl: string | null;
  code: string;
}): Promise<{ familyId: string; familyName: string }> {
  const db = getDb();

  return db.runTransaction(async (tx) => {
    const codeSnap = await tx.get(inviteCodeDoc(params.code));
    if (!codeSnap.exists) {
      throw invalidInput('招待コードが見つかりません。コードを確認してください。');
    }
    const codeData = codeSnap.data() ?? {};
    const expiresAt = codeData.expiresAt as Timestamp | undefined;
    if (expiresAt && expiresAt.toMillis() < Date.now()) {
      throw invalidInput('この招待コードは有効期限が切れています。パートナーに再発行してもらってください。');
    }

    const familyId = str(codeData.familyId);
    if (!familyId) throw invalidInput('招待コードが正しくありません。');

    const familyRef = familyDoc(familyId);
    const [familySnap, membersSnap] = await Promise.all([
      tx.get(familyRef),
      tx.get(membersCol(familyId)),
    ]);
    if (!familySnap.exists) throw notFound('招待先のペアが見つかりません。');

    if (membersSnap.docs.some((doc) => doc.id === params.userId)) {
      throw conflict('すでにこのペアに参加しています。');
    }
    if (membersSnap.size >= PAIR_MAX_MEMBERS) {
      throw conflict('このペアはすでにふたりそろっています。');
    }

    // 先に参加した人が使っていない色を割り当てる
    const usedColors = new Set(membersSnap.docs.map((doc) => doc.data().color));
    const color = MEMBER_COLORS.find((c) => !usedColors.has(c)) ?? MEMBER_COLORS[1];

    const now = FieldValue.serverTimestamp();
    tx.set(memberDoc(familyId, params.userId), {
      userId: params.userId,
      displayName: params.displayName,
      photoUrl: params.photoUrl,
      color,
      joinedAt: now,
    });
    tx.update(familyRef, {
      memberCount: FieldValue.increment(1),
      updatedAt: now,
    });
    tx.set(
      userDoc(params.userId),
      {
        familyIds: FieldValue.arrayUnion(familyId),
        lastActiveFamilyId: familyId,
        updatedAt: now,
      },
      { merge: true },
    );

    return { familyId, familyName: str(familySnap.data()?.name, 'ふたり') };
  });
}

/**
 * 保存されている担当ルールを読み込む。
 * 知らないカテゴリや形の崩れたルールは無視する (= 折半として扱われる)。
 */
export function parseCategoryRules(value: unknown): CategoryRules {
  if (!value || typeof value !== 'object') return {};
  const rules: CategoryRules = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!(CATEGORY_IDS as readonly string[]).includes(key)) continue;
    if (!raw || typeof raw !== 'object') continue;
    const rule = raw as { type?: unknown; userId?: unknown };
    if (rule.type === 'split') rules[key as CategoryId] = { type: 'split' };
    else if (rule.type === 'owner' && typeof rule.userId === 'string' && rule.userId) {
      rules[key as CategoryId] = { type: 'owner', userId: rule.userId };
    }
  }
  return rules;
}

export async function getFamily(familyId: string): Promise<Family | null> {
  const snap = await familyDoc(familyId).get();
  if (!snap.exists) return null;
  const data = snap.data() ?? {};
  return {
    id: snap.id,
    name: str(data.name, 'ふたり'),
    createdBy: str(data.createdBy),
    memberCount: num(data.memberCount, 0),
    categoryRules: parseCategoryRules(data.categoryRules),
    visibleCategoryIds: normalizeVisibleCategoryIds(data.visibleCategoryIds),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export async function listMembers(familyId: string): Promise<FamilyMember[]> {
  const snap = await membersCol(familyId).orderBy('joinedAt', 'asc').get();
  return snap.docs.map((doc, index) => {
    const data = doc.data();
    const color = (MEMBER_COLORS as readonly string[]).includes(data.color)
      ? (data.color as MemberColor)
      : (MEMBER_COLORS[index] ?? MEMBER_COLORS[0]);
    return {
      userId: doc.id,
      displayName: str(data.displayName, 'メンバー'),
      photoUrl: strOrNull(data.photoUrl),
      color,
      joinedAt: tsToIso(data.joinedAt),
    };
  });
}

/** 現在有効な招待コード。期限切れなら null。 */
export async function getActiveInviteCode(familyId: string): Promise<InviteCodeInfo | null> {
  const snap = await familyDoc(familyId).get();
  if (!snap.exists) return null;
  const data = snap.data() ?? {};
  const code = strOrNull(data.inviteCode);
  const expiresAt = data.inviteCodeExpiresAt as Timestamp | undefined;
  if (!code || !expiresAt || expiresAt.toMillis() < Date.now()) return null;
  return {
    code,
    familyId,
    expiresAt: expiresAt.toDate().toISOString(),
    createdBy: str(data.createdBy),
    createdAt: tsToIso(data.createdAt),
  };
}

/** 招待コードを再発行する (古いコードは削除して使えなくする) */
export async function regenerateInviteCode(params: {
  familyId: string;
  userId: string;
}): Promise<InviteCodeInfo> {
  const db = getDb();
  const code = generateInviteCode();
  const expiresAt = Timestamp.fromMillis(Date.now() + INVITE_CODE_TTL_MS);
  const familyRef = familyDoc(params.familyId);

  const snap = await familyRef.get();
  const previousCode = strOrNull(snap.data()?.inviteCode);

  const batch = db.batch();
  if (previousCode) batch.delete(inviteCodeDoc(previousCode));
  batch.set(inviteCodeDoc(code), {
    familyId: params.familyId,
    createdBy: params.userId,
    createdAt: FieldValue.serverTimestamp(),
    expiresAt,
  });
  batch.update(familyRef, {
    inviteCode: code,
    inviteCodeExpiresAt: expiresAt,
    updatedAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();

  logger.info('招待コードを再発行しました', {
    userId: params.userId,
    familyId: params.familyId,
    action: 'family.invite_code.regenerate',
  });

  return {
    code,
    familyId: params.familyId,
    expiresAt: expiresAt.toDate().toISOString(),
    createdBy: params.userId,
    createdAt: new Date().toISOString(),
  };
}

/**
 * カテゴリの担当ルールと、記録画面に出すカテゴリを保存する。
 * 担当者がペアのメンバーかどうかは呼び出し側 (Server Action) で検証する。
 * 過去の記録の負担額は書き込み時に確定しているので、ここで変えても変わらない。
 * 非表示にしたカテゴリの過去の記録・固定費も、そのまま残る。
 */
export async function updateCategorySettings(params: {
  familyId: string;
  userId: string;
  rules: Partial<Record<CategoryId, CategoryRule>>;
  visibleCategoryIds: CategoryId[];
}): Promise<void> {
  await familyDoc(params.familyId).update({
    categoryRules: params.rules,
    visibleCategoryIds: normalizeVisibleCategoryIds(params.visibleCategoryIds),
    updatedAt: FieldValue.serverTimestamp(),
  });
  logger.info('カテゴリの設定を変更しました', {
    userId: params.userId,
    familyId: params.familyId,
    action: 'family.category_rules.update',
  });
}

/** 表示名の変更 (users とすべての members ドキュメントを揃える) */
export async function updateDisplayName(params: {
  userId: string;
  familyIds: string[];
  displayName: string;
}): Promise<void> {
  const db = getDb();
  const batch = db.batch();
  batch.set(
    userDoc(params.userId),
    { displayName: params.displayName, updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );
  for (const familyId of params.familyIds) {
    batch.update(memberDoc(familyId, params.userId), { displayName: params.displayName });
  }
  await batch.commit();
}

/**
 * 自分自身がペアから抜ける。
 * これまでの記録は残る (残ったパートナーが見返せるように)。
 * 抜けた人が担当だったカテゴリは、自動的に折半として扱われる
 * (src/lib/money/shares.ts の resolveCategoryRule)。
 */
export async function leaveFamily(params: { familyId: string; userId: string }): Promise<void> {
  const db = getDb();
  const batch = db.batch();
  batch.delete(memberDoc(params.familyId, params.userId));
  batch.update(familyDoc(params.familyId), {
    memberCount: FieldValue.increment(-1),
    updatedAt: FieldValue.serverTimestamp(),
  });
  batch.set(
    userDoc(params.userId),
    {
      familyIds: FieldValue.arrayRemove(params.familyId),
      lastActiveFamilyId: null,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
  await batch.commit();

  logger.info('ペアから抜けました', {
    userId: params.userId,
    familyId: params.familyId,
    action: 'family.leave',
  });
}
