import type { Metadata } from 'next';
import Link from 'next/link';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { getActiveInviteCode } from '@/lib/data/families';
import { listRecurring, postDueRecurring } from '@/lib/data/recurring';
import { listMonthTransactions, listOpenTransactions } from '@/lib/data/transactions';
import { computeNetBalance, summarizeMonth } from '@/lib/money/balance';
import { isDueToday, upcomingPayments } from '@/lib/money/recurring';
import {
  currentJstMonthKey,
  formatJstMonth,
  jstInputToUtc,
  relativeDayLabel,
  todayJstDayKey,
} from '@/lib/datetime';
import { formatYen } from '@/lib/format';
import { findMember, toMemberViews } from '@/lib/members';
import { CATEGORY_EMOJI } from '@/lib/types';
import { AppHeader } from '@/components/nav/app-header';
import { Card, CardHeader, EmptyState } from '@/components/ui/card';
import { ButtonLink } from '@/components/ui/button';
import { FormSuccess } from '@/components/ui/field';
import { MemberDot } from '@/components/ui/member-dot';
import { BurdenBar } from '@/features/money/burden-bar';
import { TransactionRow } from '@/features/transactions/transaction-row';
import { InviteCodeCard } from '@/features/family/settings-forms';
import { cn } from '@/lib/cn';

export const metadata: Metadata = { title: 'ホーム' };
export const dynamic = 'force-dynamic';

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string }>;
}) {
  const session = await requireSession();
  const params = await searchParams;
  const todayKey = todayJstDayKey();
  const monthKey = currentJstMonthKey();

  const [household, recurring] = await Promise.all([
    getHousehold(session.familyId),
    listRecurring(session.familyId),
  ]);

  // 引き落とし日を過ぎた固定費 (金額が決まっているもの) を、一覧を読む前に記録しておく
  await postDueRecurring({
    familyId: session.familyId,
    userId: session.userId,
    todayKey,
    context: household,
    items: recurring,
  });

  /*
   * 依存関係のない読み取りは Promise.all でまとめる。
   * 直列にすると Cloud Run のリクエスト時間が伸びて課金も増えるため。
   */
  const hasPartner = household.members.length >= 2;
  const [monthTransactions, openTransactions, inviteCode] = await Promise.all([
    listMonthTransactions({ familyId: session.familyId, yearMonth: monthKey }),
    listOpenTransactions(session.familyId),
    hasPartner ? Promise.resolve(null) : getActiveInviteCode(session.familyId),
  ]);

  const members = toMemberViews(household.members, session.userId);
  const summary = summarizeMonth(monthTransactions, household.memberIds);
  const net = computeNetBalance(openTransactions, household.memberIds);

  // 金額を入力してもらう固定費 (毎回金額が変わるもの、支払う人が抜けたもの)
  const pendingInputs = recurring.filter(
    (item) =>
      isDueToday(item, todayKey) &&
      (item.amount === null || !household.memberIds.includes(item.paidBy)),
  );
  const upcoming = upcomingPayments(recurring, todayKey, 7);

  const setup = {
    invited: hasPartner,
    rulesSet: Object.values(household.rules).some((rule) => rule?.type === 'owner'),
    hasFixedCosts: recurring.length > 0,
  };
  const setupDone = setup.invited && setup.rulesSet && setup.hasFixedCosts;

  return (
    <>
      <AppHeader session={session} />
      <main className="mx-auto w-full max-w-3xl px-4 py-4">
        <div className="flex flex-col gap-4 pb-4">
          {params.saved === '1' ? (
            <div className="animate-in flex items-center gap-3">
              <div className="flex-1">
                <FormSuccess message="記録しました。" />
              </div>
              <ButtonLink href="/add" size="sm" variant="secondary">
                続けて記録
              </ButtonLink>
            </div>
          ) : null}

          {!setupDone ? (
            <Card>
              <CardHeader title="はじめの準備" />
              <ol className="flex flex-col divide-y divide-line">
                <SetupStep done={setup.invited} index={1} title="パートナーを招待する">
                  {!setup.invited ? (
                    <InviteCodeCard
                      familyId={session.familyId}
                      code={inviteCode?.code ?? null}
                      expiresAt={inviteCode?.expiresAt ?? null}
                    />
                  ) : null}
                </SetupStep>
                <SetupStep
                  done={setup.rulesSet}
                  index={2}
                  title="カテゴリの担当を決める"
                  href="/settings/categories"
                  description="家賃は自分、食費はパートナー、のように決めておくと、記録するだけで誰の負担かが分かれます。"
                />
                <SetupStep
                  done={setup.hasFixedCosts}
                  index={3}
                  title="固定費を登録する"
                  href="/fixed-costs/new"
                  description="家賃やサブスクを登録すると、引き落とし日に自動で記録されます。"
                />
              </ol>
            </Card>
          ) : null}

          {/* 今月のふたりの負担 */}
          <Link
            href="/transactions"
            className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 transition-colors hover:bg-surface-muted"
          >
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-sm text-ink-soft">{formatJstMonth(new Date())}のふたりの支出</p>
              <p className="tabular text-2xl font-bold text-ink">{formatYen(summary.total)}</p>
            </div>
            <BurdenBar members={members} burdenByMember={summary.burdenByMember} />
          </Link>

          {/* 立替の精算 */}
          {hasPartner ? (
            <Card className="p-4">
              {net ? (
                <div className="flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-ink-soft">💸 立替の精算</p>
                    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[15px] font-medium text-ink">
                      <MemberDot color={findMember(members, net.fromUserId).color} />
                      {findMember(members, net.fromUserId).label}
                      <span className="text-ink-faint">→</span>
                      <MemberDot color={findMember(members, net.toUserId).color} />
                      {findMember(members, net.toUserId).label}
                      <span className="tabular ml-1 text-xl font-bold">{formatYen(net.amount)}</span>
                    </p>
                    <p className="mt-0.5 text-xs text-ink-faint">
                      未精算の立替 {openTransactions.length}件 を差し引きした金額です
                    </p>
                  </div>
                  <ButtonLink href="/settle" size="sm">
                    精算する
                  </ButtonLink>
                </div>
              ) : openTransactions.length > 0 ? (
                <div className="flex items-center gap-3">
                  <p className="flex-1 text-sm text-ink-soft">
                    💸 立替 {openTransactions.length}件 は相殺されています
                  </p>
                  <ButtonLink href="/settle" size="sm" variant="secondary">
                    精算済みにする
                  </ButtonLink>
                </div>
              ) : (
                <p className="text-sm text-ink-soft">💸 精算していない立替はありません</p>
              )}
            </Card>
          ) : null}

          {/* 金額の入力待ちの固定費 */}
          {pendingInputs.length > 0 ? (
            <Card>
              <CardHeader title="金額の入力をお願いします" />
              <ul className="divide-y divide-line">
                {pendingInputs.map((item) => (
                  <li key={item.id}>
                    <Link
                      href={`/add?recurring=${item.id}`}
                      className="flex min-h-[56px] items-center gap-3 px-4 py-2 transition-colors hover:bg-surface-muted"
                    >
                      <span className="text-lg" aria-hidden>
                        {CATEGORY_EMOJI[item.categoryId]}
                      </span>
                      <span className="flex-1 text-[15px] text-ink">
                        {item.name}の金額がまだ入っていません
                      </span>
                      <span className="text-sm font-medium text-brand">入力する ›</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          {/* 近いうちの引き落とし */}
          {upcoming.length > 0 ? (
            <Card>
              <CardHeader
                title="近いうちの引き落とし"
                action={
                  <Link href="/fixed-costs" className="text-sm font-medium text-brand">
                    固定費
                  </Link>
                }
              />
              <ul className="divide-y divide-line">
                {upcoming.map(({ item, dueDate }) => {
                  const payer = findMember(members, item.paidBy);
                  return (
                    <li
                      key={`${item.id}-${dueDate}`}
                      className="flex min-h-[52px] items-center gap-3 px-4 py-2"
                    >
                      <span className="w-14 shrink-0 text-sm font-medium text-ink-soft">
                        {relativeDayLabel(jstInputToUtc(dueDate))}
                      </span>
                      <span className="text-lg" aria-hidden>
                        {CATEGORY_EMOJI[item.categoryId]}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] text-ink">{item.name}</span>
                        <span className="flex items-center gap-1 text-xs text-ink-faint">
                          <MemberDot size="sm" color={payer.color} />
                          {payer.label}の支払い
                        </span>
                      </span>
                      <span className="tabular text-[15px] font-semibold text-ink">
                        {item.amount !== null ? formatYen(item.amount) : '金額未定'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </Card>
          ) : null}

          {/* 最近の記録 */}
          <Card>
            <CardHeader
              title="最近の記録"
              action={
                <Link href="/transactions" className="text-sm font-medium text-brand">
                  すべて見る
                </Link>
              }
            />
            {monthTransactions.length === 0 ? (
              <EmptyState
                icon="🧾"
                title="今月の記録はまだありません"
                description="下の ＋ ボタンから、金額とカテゴリを選ぶだけで記録できます"
                action={
                  <ButtonLink href="/add" size="sm">
                    支出を記録する
                  </ButtonLink>
                }
              />
            ) : (
              <ul className="divide-y divide-line">
                {monthTransactions.slice(0, 5).map((transaction) => (
                  <li key={transaction.id}>
                    <TransactionRow transaction={transaction} members={members} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </main>
    </>
  );
}

function SetupStep({
  done,
  index,
  title,
  description,
  href,
  children,
}: {
  done: boolean;
  index: number;
  title: string;
  description?: string;
  href?: string;
  children?: React.ReactNode;
}) {
  const heading = (
    <div className="flex items-start gap-3">
      <span
        className={cn(
          'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold',
          done ? 'bg-accent text-white' : 'bg-surface-muted text-ink-soft',
        )}
        aria-hidden
      >
        {done ? '✓' : index}
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn('text-[15px] font-medium', done ? 'text-ink-faint line-through' : 'text-ink')}>
          {title}
          <span className="sr-only">{done ? '（完了）' : '（未完了）'}</span>
        </p>
        {!done && description ? (
          <p className="mt-0.5 text-xs leading-relaxed text-ink-faint">{description}</p>
        ) : null}
      </div>
      {!done && href ? <span className="text-sm font-medium text-brand">›</span> : null}
    </div>
  );

  return (
    <li className="px-4 py-3">
      {!done && href ? (
        <Link href={href} className="block">
          {heading}
        </Link>
      ) : (
        heading
      )}
      {children ? <div className="mt-3 pl-9">{children}</div> : null}
    </li>
  );
}
