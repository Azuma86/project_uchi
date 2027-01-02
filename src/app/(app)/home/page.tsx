import type { Metadata } from 'next';
import Link from 'next/link';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { getActiveInviteCode } from '@/lib/data/families';
import { listTransactionsWithUnreadComments } from '@/lib/data/comments';
import { listMonthPersonalExpenses } from '@/lib/data/personal-expenses';
import { listRecurring, postDueRecurring } from '@/lib/data/recurring';
import { listMonthTransactions, listOpenTransactions } from '@/lib/data/transactions';
import { computeNetBalance, summarizeMonth } from '@/lib/money/balance';
import { buildMyMonth } from '@/lib/money/my-month';
import { needsAmountInput, pendingMonths, upcomingPayments } from '@/lib/money/recurring';
import {
  currentJstMonthKey,
  jstInputToUtc,
  relativeDayLabel,
  shortMonthLabel,
  todayJstDayKey,
} from '@/lib/datetime';
import { findMember, toMemberViews, type MemberView } from '@/lib/members';
import { CATEGORY_LABEL } from '@/lib/types';
import { AppHeader } from '@/components/nav/app-header';
import { Card, EmptyState, PageMain, SectionHeader } from '@/components/ui/card';
import { ButtonLink } from '@/components/ui/button';
import { Avatar } from '@/components/ui/avatar';
import { Chip } from '@/components/ui/badge';
import { CategoryIcon } from '@/components/ui/category-icon';
import {
  ArrowRightIcon,
  CheckIcon,
  ChevronRightIcon,
  LockIcon,
  ReceiptIcon,
  SwapIcon,
} from '@/components/ui/icons';
import { MemberDot } from '@/components/ui/member-dot';
import { Yen } from '@/components/ui/yen';
import { BurdenBar } from '@/features/money/burden-bar';
import { PendingEntries } from '@/features/offline/pending-entries';
import { SkipMonthButton } from '@/features/fixed-costs/skip-month-button';
import { TransactionRow } from '@/features/transactions/transaction-row';
import { InviteCodeCard } from '@/features/family/settings-forms';
import { cn } from '@/lib/cn';

export const metadata: Metadata = { title: 'ホーム' };
export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const session = await requireSession();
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
  const [
    monthTransactions,
    openTransactions,
    inviteCode,
    personalExpenses,
    commented,
  ] = await Promise.all([
    listMonthTransactions({ familyId: session.familyId, yearMonth: monthKey }),
    listOpenTransactions(session.familyId),
    hasPartner ? Promise.resolve(null) : getActiveInviteCode(session.familyId),
    listMonthPersonalExpenses({ userId: session.userId, yearMonth: monthKey }),
    listTransactionsWithUnreadComments({ familyId: session.familyId, userId: session.userId }),
  ]);

  const members = toMemberViews(household.members, session.userId);
  const summary = summarizeMonth(monthTransactions, household.memberIds);
  const net = computeNetBalance(openTransactions, household.memberIds);
  // 自分の記録 (自分だけの記録 + ふたりの支出の自分の負担)。ふたりの分は上で読んだ今月の記録を使い回す
  const myMonth = buildMyMonth({
    personal: personalExpenses,
    transactions: monthTransactions,
    userId: session.userId,
  });

  // 金額を入力してもらう固定費 (毎回金額が変わるもの、支払う人が抜けたもの)。
  // 何か月分かたまっていても、古い月から 1 つずつ出す (入力するか「なし」にすると次の月が出る)
  const pendingInputs = recurring.flatMap((item) => {
    if (!needsAmountInput(item, household.memberIds)) return [];
    const month = pendingMonths(item, todayKey)[0];
    return month ? [{ item, month }] : [];
  });
  const upcoming = upcomingPayments(recurring, todayKey, 7);

  const setup = {
    invited: hasPartner,
    rulesSet: Object.values(household.rules).some((rule) => rule?.type === 'owner'),
    hasFixedCosts: recurring.length > 0,
  };
  const setupDoneCount = Object.values(setup).filter(Boolean).length;
  const setupDone = setupDoneCount === 3;
  const monthNumber = Number(monthKey.slice(5));

  return (
    <>
      <AppHeader session={session} />
      <PageMain>

        <div className="flex flex-col gap-6">
          <PendingEntries userId={session.userId} members={members} />

          {!setupDone ? (
            <Card>
              <div className="flex items-center gap-3 px-4 pb-1 pt-4">
                <h2 className="flex-1 text-[15px] font-bold text-ink">はじめの準備</h2>
                <span className="tabular text-sm font-semibold text-ink-faint">
                  {setupDoneCount} / 3
                </span>
              </div>
              <div className="mx-4 mb-2 h-1.5 overflow-hidden rounded-full bg-surface-muted">
                <div
                  className="h-full rounded-full bg-accent transition-all"
                  style={{ width: `${(setupDoneCount / 3) * 100}%` }}
                />
              </div>
              <ol className="flex flex-col">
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

          {/* 今月のふたりの負担 (このアプリの顔なので、いちばん大きく見せる) */}
          <Link
            href="/transactions"
            className="group rounded-[24px] border border-line/70 bg-surface p-5 shadow-card transition-shadow hover:shadow-raised"
          >
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-bold text-ink-soft">{monthNumber}月のふたりの支出</p>
              <span className="flex items-center gap-0.5 text-xs font-semibold text-ink-faint transition-colors group-hover:text-brand">
                {summary.count}件
                <ChevronRightIcon size={16} />
              </span>
            </div>
            <Yen
              value={summary.total}
              className="mt-1 block text-[40px] font-extrabold leading-tight tracking-tight text-ink"
            />
            <div className="mt-4">
              <BurdenBar members={members} burdenByMember={summary.burdenByMember} />
            </div>
          </Link>

          {/* 立替の精算 */}
          {hasPartner ? (
            net ? (
              <SettlementCard
                from={findMember(members, net.fromUserId)}
                to={findMember(members, net.toUserId)}
                amount={net.amount}
                count={openTransactions.length}
              />
            ) : (
              <Card className="flex items-center gap-3 p-4">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
                  {openTransactions.length > 0 ? <SwapIcon size={18} /> : <CheckIcon size={18} />}
                </span>
                <p className="flex-1 text-sm font-semibold text-ink-soft">
                  {openTransactions.length > 0
                    ? `立替${openTransactions.length}件は相殺されています`
                    : '精算していない立替はありません'}
                </p>
                {openTransactions.length > 0 ? (
                  <ButtonLink href="/settle" size="sm" variant="secondary">
                    精算済みにする
                  </ButtonLink>
                ) : null}
              </Card>
            )
          ) : null}

          {/* 相手から届いた、まだ読んでいないひとこと */}
          {commented.length > 0 ? (
            <section>
              <SectionHeader title="ひとことが届いています" meta={`${commented.length}件`} />
              <Card className="overflow-hidden">
                <ul className="divide-y divide-line/70">
                  {commented.slice(0, 5).map((transaction) => {
                    const latest = transaction.comments
                      .filter((comment) => comment.userId !== session.userId && !comment.read)
                      .at(-1);
                    return (
                      <li key={transaction.id}>
                        <Link
                          href={`/transactions/${transaction.id}#comments`}
                          className="flex min-h-[64px] items-center gap-3 px-4 py-2.5 transition-colors hover:bg-surface-muted/60 active:bg-surface-muted"
                        >
                          <CategoryIcon categoryId={transaction.categoryId} size="sm" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[15px] font-semibold text-ink">
                              {latest?.text}
                            </span>
                            <span className="block truncate text-xs text-ink-faint">
                              {transaction.memo || CATEGORY_LABEL[transaction.categoryId]} ・{' '}
                              <Yen value={transaction.amount} />
                            </span>
                          </span>
                          <ChevronRightIcon size={18} className="shrink-0 text-ink-faint" />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            </section>
          ) : null}

          {/* 金額の入力待ちの固定費 */}
          {pendingInputs.length > 0 ? (
            <section>
              <SectionHeader
                title={
                  <span className="flex items-center gap-2">
                    金額の入力をお願いします
                    <Chip tone="warn">{pendingInputs.length}件</Chip>
                  </span>
                }
              />
              <Card className="overflow-hidden">
                <ul className="divide-y divide-line/70">
                  {pendingInputs.map(({ item, month }) => (
                    <li
                      key={`${item.id}-${month}`}
                      className="relative flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-muted/60"
                    >
                      <CategoryIcon categoryId={item.categoryId} size="sm" />
                      {/* 名前が切れて違う固定費を「なし」にしないよう、名前だけで 1 段使う */}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[15px] font-semibold text-ink">{item.name}</p>
                        <div className="flex items-center gap-1">
                          <p className="flex-1 text-xs text-ink-faint">{shortMonthLabel(month)}分</p>
                          <SkipMonthButton
                            familyId={session.familyId}
                            recurringId={item.id}
                            name={item.name}
                            month={month}
                            isThisMonth={month === monthKey}
                          />
                          {/*
                            行のどこを押しても入力画面が開くよう、リンクの押せる範囲を行全体に広げる。
                            押したときに縮む pressable (ButtonLink) は使わない
                            (transform が付いた瞬間に ::after の基準がボタン自身になり、押せる範囲が縮む)
                          */}
                          <Link
                            href={`/add?recurring=${item.id}&month=${month}`}
                            className="after:absolute after:inset-0 after:content-['']"
                          >
                            <span className="flex items-center gap-0.5 rounded-full bg-brand-soft px-3 py-1.5 text-sm font-bold text-brand-dark">
                              入力する
                              <ChevronRightIcon size={14} />
                            </span>
                          </Link>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          ) : null}

          {/* 近いうちの引き落とし */}
          {upcoming.length > 0 ? (
            <section>
              <SectionHeader title="もうすぐの引き落とし" href="/fixed-costs" linkLabel="固定費" />
              <Card className="overflow-hidden">
                <ul className="divide-y divide-line/70">
                  {upcoming.map(({ item, dueDate }) => {
                    const payer = findMember(members, item.paidBy);
                    const relative = relativeDayLabel(jstInputToUtc(dueDate));
                    return (
                      <li
                        key={`${item.id}-${dueDate}`}
                        className="flex min-h-[64px] items-center gap-3 px-4 py-2.5"
                      >
                        <span
                          className={cn(
                            'flex w-12 shrink-0 flex-col items-center rounded-xl py-1.5',
                            relative === '今日' ? 'bg-brand-soft text-brand-dark' : 'bg-surface-muted text-ink',
                          )}
                        >
                          <span className="text-[10px] font-bold leading-tight opacity-80">{relative}</span>
                          <span className="tabular text-lg font-extrabold leading-tight">
                            {Number(dueDate.slice(8))}
                            <span className="text-[10px] font-bold">日</span>
                          </span>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-semibold text-ink">
                            {item.name}
                          </span>
                          <span className="flex items-center gap-1 text-xs text-ink-faint">
                            <MemberDot size="sm" color={payer.color} />
                            {payer.label}の支払い
                          </span>
                        </span>
                        {item.amount !== null ? (
                          <Yen value={item.amount} className="text-base font-bold text-ink" />
                        ) : (
                          <span className="text-sm font-semibold text-ink-faint">金額未定</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </Card>
            </section>
          ) : null}

          {/* 最近の記録 */}
          <section>
            <SectionHeader title="最近の記録" href="/transactions" />
            <Card className="overflow-hidden">
              {monthTransactions.length === 0 ? (
                <EmptyState
                  icon={<ReceiptIcon size={28} />}
                  title="今月の記録はまだありません"
                  description="金額とカテゴリを選ぶだけで、誰の負担かが自動で分かれます"
                  action={
                    <ButtonLink href="/add" size="md">
                      支出を記録する
                    </ButtonLink>
                  }
                />
              ) : (
                <ul className="divide-y divide-line/70">
                  {monthTransactions.slice(0, 5).map((transaction) => (
                    <li key={transaction.id}>
                      <TransactionRow transaction={transaction} members={members} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </section>

          {/* 自分の記録 (自分にだけ見える) */}
          <section>
            <SectionHeader title="自分の記録" />
            <Card className="overflow-hidden">
              <Link
                href="/me"
                className="flex min-h-[68px] items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-muted/60 active:bg-surface-muted"
              >
                <span
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-surface-muted text-ink-soft"
                  aria-hidden
                >
                  <LockIcon size={20} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-semibold text-ink">{monthNumber}月の自分の支出</p>
                  <p className="mt-0.5 truncate text-xs text-ink-faint">
                    あなたにだけ見えます
                  </p>
                </div>
                <Yen value={myMonth.total} className="shrink-0 text-base font-bold text-ink" />
                <ChevronRightIcon size={18} className="shrink-0 text-ink-faint" />
              </Link>
            </Card>
          </section>
        </div>
      </PageMain>
    </>
  );
}

/** 「誰が誰にいくら渡せば精算が終わるか」を、ふたりのアバターと矢印で見せる */
function SettlementCard({
  from,
  to,
  amount,
  count,
}: {
  from: MemberView;
  to: MemberView;
  amount: number;
  count: number;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-1.5 text-sm font-bold text-ink-soft">
        <SwapIcon size={18} />
        立替の精算
        <span className="ml-auto text-xs font-semibold text-ink-faint">未精算 {count}件</span>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <span className="flex shrink-0 items-center gap-1">
          <Avatar displayName={from.displayName} photoUrl={from.photoUrl} color={from.color} />
          <ArrowRightIcon size={16} className="text-ink-faint" />
          <Avatar displayName={to.displayName} photoUrl={to.photoUrl} color={to.color} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-semibold text-ink-faint">
            {from.label}から{to.label}へ
          </span>
          <Yen value={amount} className="block text-2xl font-extrabold leading-tight text-ink" />
        </span>
        <ButtonLink href="/settle" size="sm">
          精算する
        </ButtonLink>
      </div>
    </Card>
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
          'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold',
          done ? 'bg-accent text-on-accent' : 'border-2 border-line bg-surface text-ink-soft',
        )}
        aria-hidden
      >
        {done ? <CheckIcon size={15} strokeWidth={2.6} /> : index}
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        <p className={cn('text-[15px] font-semibold', done ? 'text-ink-faint line-through' : 'text-ink')}>
          {title}
          <span className="sr-only">{done ? '（完了）' : '（未完了）'}</span>
        </p>
        {!done && description ? (
          <p className="mt-0.5 text-xs leading-relaxed text-ink-faint">{description}</p>
        ) : null}
      </div>
      {!done && href ? <ChevronRightIcon size={18} className="mt-1 text-ink-faint" /> : null}
    </div>
  );

  return (
    <li>
      {!done && href ? (
        <Link href={href} className="block px-4 py-3 transition-colors hover:bg-surface-muted/60">
          {heading}
        </Link>
      ) : (
        <div className="px-4 py-3">{heading}</div>
      )}
      {children ? <div className="px-4 pb-4 pl-14">{children}</div> : null}
    </li>
  );
}
