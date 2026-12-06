import type { FamilyMember, MemberColor } from '@/lib/types';

/**
 * 画面でふたりを表示するための情報。
 * 自分は「あなた」、相手は表示名で呼ぶ (「おとうさん」「ゆき」など)。
 * Server Component と Client Component の両方から使う。
 */
export type MemberView = {
  userId: string;
  label: string;
  /** 「あなた」ではなく常に表示名 (通知文やアバター用) */
  displayName: string;
  photoUrl: string | null;
  color: MemberColor | null;
  isSelf: boolean;
};

/** ペアから抜けた人の記録を表示するときの名前 */
const FORMER_MEMBER_LABEL = '以前のメンバー';

export function toMemberViews(members: FamilyMember[], selfId: string): MemberView[] {
  return members.map((member) => ({
    userId: member.userId,
    label: member.userId === selfId ? 'あなた' : member.displayName,
    displayName: member.displayName,
    photoUrl: member.photoUrl,
    color: member.color,
    isSelf: member.userId === selfId,
  }));
}

export function findMember(views: MemberView[], userId: string): MemberView {
  return (
    views.find((view) => view.userId === userId) ?? {
      userId,
      label: FORMER_MEMBER_LABEL,
      displayName: FORMER_MEMBER_LABEL,
      photoUrl: null,
      color: null,
      isSelf: false,
    }
  );
}

/** 自分以外のメンバー (パートナー)。まだ参加していなければ null。 */
export function findPartner(views: MemberView[]): MemberView | null {
  return views.find((view) => !view.isSelf) ?? null;
}

/**
 * 色ごとの Tailwind クラス。
 * Tailwind はソースの文字列からクラスを拾うので、クラス名は必ず完全な形で書く
 * (`bg-${color}` のように組み立てると CSS が生成されない)。
 */
export const MEMBER_COLOR_CLASS: Record<
  MemberColor | 'none',
  { solid: string; soft: string; text: string; border: string }
> = {
  blue: {
    solid: 'bg-brand',
    soft: 'bg-brand-soft',
    text: 'text-brand-dark',
    border: 'border-brand',
  },
  coral: {
    solid: 'bg-coral',
    soft: 'bg-coral-soft',
    text: 'text-coral-dark',
    border: 'border-coral',
  },
  none: {
    solid: 'bg-ink-faint',
    soft: 'bg-surface-muted',
    text: 'text-ink-soft',
    border: 'border-line',
  },
};

export function colorClass(color: MemberColor | null) {
  return MEMBER_COLOR_CLASS[color ?? 'none'];
}
