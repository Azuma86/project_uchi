import type { Metadata } from 'next';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { getActiveInviteCode } from '@/lib/data/families';
import { resolveCategoryRule } from '@/lib/money/shares';
import { formatJstDate } from '@/lib/datetime';
import { toMemberViews } from '@/lib/members';
import { PAIR_MAX_MEMBERS } from '@/lib/types';
import { AppHeader } from '@/components/nav/app-header';
import { Card, CardLink, PageMain, SectionHeader } from '@/components/ui/card';
import { ChevronRightIcon, LockIcon, TagIcon } from '@/components/ui/icons';
import { Avatar } from '@/components/ui/avatar';
import { MemberDot, SplitDot } from '@/components/ui/member-dot';
import { SignOutButton } from '@/features/auth/sign-out-button';
import { InviteCodeCard, LeaveFamilyForm, ProfileForm } from '@/features/family/settings-forms';
import { ThemePicker } from '@/features/theme/theme-picker';
import { APP_NAME, APP_TAGLINE } from '@/lib/constants';

export const metadata: Metadata = { title: '設定' };
export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const session = await requireSession();
  const household = await getHousehold(session.familyId);
  const hasPartner = household.members.length >= PAIR_MAX_MEMBERS;
  const inviteCode = hasPartner ? null : await getActiveInviteCode(session.familyId);
  const members = toMemberViews(household.members, session.userId);

  // 担当の内訳 (あなた 4 / パートナー 5 / 折半 3)。記録画面に出しているカテゴリだけ数える
  const counts = new Map<string, number>();
  for (const id of household.visibleCategoryIds) {
    const rule = resolveCategoryRule(id, household.rules, household.memberIds);
    const key = rule.type === 'split' ? 'split' : rule.userId;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const self = members.find((member) => member.isSelf);

  return (
    <>
      <AppHeader session={session} title="設定" size="narrow" showAccount={false} />
      <PageMain size="narrow">
        <div className="flex flex-col gap-6">
          {/* 自分 */}
          <Card className="flex items-center gap-4 p-5">
            <Avatar
              displayName={session.displayName}
              photoUrl={session.photoUrl}
              color={self?.color ?? null}
              size="xl"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-lg font-bold text-ink">{session.displayName}</p>
              <p className="truncate text-sm text-ink-faint">{session.email ?? 'メールアドレス未設定'}</p>
            </div>
          </Card>

          <section>
            <SectionHeader title="表示" />
            <ThemePicker />
          </section>

          <section>
            <SectionHeader title="ふたり" />
            <Card className="overflow-hidden">
              <ul className="divide-y divide-line/70">
                {household.members.map((member) => (
                  <li key={member.userId} className="flex items-center gap-3 px-4 py-3">
                    <Avatar
                      displayName={member.displayName}
                      photoUrl={member.photoUrl}
                      color={member.color}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 truncate text-[15px] font-semibold text-ink">
                        {member.displayName}
                        {member.userId === session.userId ? (
                          <span className="text-xs font-semibold text-ink-faint">あなた</span>
                        ) : null}
                      </p>
                      <p className="truncate text-xs text-ink-faint">
                        {formatJstDate(member.joinedAt)} に参加
                      </p>
                    </div>
                    <MemberDot color={member.color} size="lg" />
                  </li>
                ))}
              </ul>
              {!hasPartner ? (
                <div className="border-t border-line/70 p-4">
                  <p className="mb-3 text-sm font-bold text-ink">パートナーを招待する</p>
                  <InviteCodeCard
                    familyId={session.familyId}
                    code={inviteCode?.code ?? null}
                    expiresAt={inviteCode?.expiresAt ?? null}
                  />
                </div>
              ) : null}
            </Card>
          </section>

          <section>
            <SectionHeader title="分け方" />
            <CardLink href="/settings/categories" className="px-4 py-4">
              <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">
                <TagIcon size={20} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-semibold text-ink">カテゴリの担当と表示</p>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-ink-soft">
                  {members.map((member) => (
                    <span key={member.userId} className="flex items-center gap-1">
                      <MemberDot color={member.color} size="sm" />
                      {member.label} {counts.get(member.userId) ?? 0}
                    </span>
                  ))}
                  <span className="flex items-center gap-1">
                    <SplitDot size="sm" />
                    折半 {counts.get('split') ?? 0}
                  </span>
                </p>
              </div>
              <ChevronRightIcon size={20} className="text-ink-faint" />
              </div>
            </CardLink>
          </section>

          <section>
            <SectionHeader title="自分だけ" />
            <CardLink href="/me" className="px-4 py-4">
              <div className="flex items-center gap-3">
                <span
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-muted text-ink-soft"
                  aria-hidden
                >
                  <LockIcon size={20} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-semibold text-ink">自分の記録</p>
                  <p className="mt-1 text-xs text-ink-faint">
                    自分だけの支出とふたりの負担。あなたにだけ見えます
                  </p>
                </div>
                <ChevronRightIcon size={20} className="text-ink-faint" />
              </div>
            </CardLink>
          </section>

          <section>
            <SectionHeader title="プロフィール" />
            <Card>
              <ProfileForm displayName={session.displayName} />
            </Card>
          </section>

          <section>
            <SectionHeader title="アカウント" />
            <Card className="flex flex-col gap-2 p-4">
              <SignOutButton size="lg" />
              <LeaveFamilyForm familyId={session.familyId} />
            </Card>
          </section>

          <p className="text-center text-xs text-ink-faint">
            {APP_NAME} — {APP_TAGLINE}
          </p>
        </div>
      </PageMain>
    </>
  );
}
