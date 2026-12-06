import type { Metadata } from 'next';
import Link from 'next/link';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { getActiveInviteCode } from '@/lib/data/families';
import { resolveCategoryRule } from '@/lib/money/shares';
import { formatJstDate } from '@/lib/datetime';
import { toMemberViews } from '@/lib/members';
import { CATEGORY_IDS, PAIR_MAX_MEMBERS } from '@/lib/types';
import { AppHeader } from '@/components/nav/app-header';
import { Card, CardHeader } from '@/components/ui/card';
import { Avatar } from '@/components/ui/avatar';
import { MemberDot, SplitDot } from '@/components/ui/member-dot';
import { SignOutButton } from '@/features/auth/sign-out-button';
import { InviteCodeCard, LeaveFamilyForm, ProfileForm } from '@/features/family/settings-forms';
import { APP_NAME, APP_TAGLINE } from '@/lib/constants';

export const metadata: Metadata = { title: '設定' };
export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const session = await requireSession();
  const household = await getHousehold(session.familyId);
  const hasPartner = household.members.length >= PAIR_MAX_MEMBERS;
  const inviteCode = hasPartner ? null : await getActiveInviteCode(session.familyId);
  const members = toMemberViews(household.members, session.userId);

  // 担当の内訳 (あなた 4 / パートナー 5 / 折半 3)
  const counts = new Map<string, number>();
  for (const id of CATEGORY_IDS) {
    const rule = resolveCategoryRule(id, household.rules, household.memberIds);
    const key = rule.type === 'split' ? 'split' : rule.userId;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return (
    <>
      <AppHeader session={session} title="設定" />
      <main className="mx-auto w-full max-w-2xl px-4 py-4">
        <div className="flex flex-col gap-4 pb-6">
          <Card>
            <CardHeader title="ふたり" />
            <ul className="divide-y divide-line">
              {household.members.map((member) => (
                <li key={member.userId} className="flex items-center gap-3 px-4 py-3">
                  <Avatar
                    displayName={member.displayName}
                    photoUrl={member.photoUrl}
                    color={member.color}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 truncate text-[15px] font-medium text-ink">
                      {member.displayName}
                      {member.userId === session.userId ? (
                        <span className="text-xs text-ink-faint">(あなた)</span>
                      ) : null}
                    </p>
                    <p className="truncate text-xs text-ink-faint">
                      {formatJstDate(member.joinedAt)} に参加
                    </p>
                  </div>
                </li>
              ))}
            </ul>
            {!hasPartner ? (
              <div className="border-t border-line p-4">
                <p className="mb-3 text-sm font-medium text-ink">パートナーを招待する</p>
                <InviteCodeCard
                  familyId={session.familyId}
                  code={inviteCode?.code ?? null}
                  expiresAt={inviteCode?.expiresAt ?? null}
                />
              </div>
            ) : null}
          </Card>

          <Link
            href="/settings/categories"
            className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-4 transition-colors hover:bg-surface-muted"
          >
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold text-ink">カテゴリの担当</p>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-soft">
                {members.map((member) => (
                  <span key={member.userId} className="flex items-center gap-1">
                    <MemberDot color={member.color} />
                    {member.label} {counts.get(member.userId) ?? 0}
                  </span>
                ))}
                <span className="flex items-center gap-1">
                  <SplitDot />
                  折半 {counts.get('split') ?? 0}
                </span>
              </p>
            </div>
            <span className="text-sm font-medium text-brand">変更 ›</span>
          </Link>

          <Card>
            <CardHeader title="プロフィール" />
            <ProfileForm displayName={session.displayName} />
          </Card>

          <Card>
            <CardHeader title="アカウント" />
            <div className="flex flex-col gap-2 p-4">
              <p className="text-sm text-ink-soft">{session.email ?? 'メールアドレス未設定'}</p>
              <SignOutButton size="lg" />
            </div>
            <LeaveFamilyForm familyId={session.familyId} />
          </Card>

          <p className="text-center text-xs text-ink-faint">
            {APP_NAME} — {APP_TAGLINE}
          </p>
        </div>
      </main>
    </>
  );
}
