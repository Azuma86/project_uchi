import type { MemberView } from '@/lib/members';
import type { CategoryId, CategoryRules } from '@/lib/types';

/**
 * 圏外でも記録画面を出せるように端末に置いておく、ペアの控え。
 *
 * 記録画面を描くのに要るもの (名前・色・カテゴリの担当・表示するカテゴリ) だけを持つ。
 * 金額・履歴・メールアドレス・写真の URL は入れない。
 * つながって画面を開くたびに置き換え、ログアウトしたら消す。
 */
export type OfflineProfile = {
  userId: string;
  familyId: string;
  members: MemberView[];
  rules: CategoryRules;
  visibleCategoryIds: CategoryId[];
};

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const KEY = 'uchi:offline-profile';
/** 形を変えたら上げる。古い形の控えは無いものとして扱い、次につながったときに作り直す */
const VERSION = 1;

export function readOfflineProfile(raw: string | null): OfflineProfile | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as { version?: number; profile?: OfflineProfile } | null;
    const profile = value?.version === VERSION ? value.profile : null;
    if (
      !profile?.userId ||
      !profile.familyId ||
      !Array.isArray(profile.members) ||
      !Array.isArray(profile.visibleCategoryIds) ||
      typeof profile.rules !== 'object'
    ) {
      return null;
    }
    return profile;
  } catch {
    return null;
  }
}

export function offlineProfileText(store: Store): string | null {
  return store.getItem(KEY);
}

export function saveOfflineProfile(store: Store, profile: OfflineProfile): void {
  const members = profile.members.map((member) => ({ ...member, photoUrl: null }));
  try {
    store.setItem(KEY, JSON.stringify({ version: VERSION, profile: { ...profile, members } }));
  } catch {
    // 書けなくても、つながっている間の操作には影響しない
  }
}

export function clearOfflineProfile(store: Store): void {
  store.removeItem(KEY);
}
