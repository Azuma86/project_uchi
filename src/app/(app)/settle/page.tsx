import type { Metadata } from 'next';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { postDueRecurring } from '@/lib/data/recurring';
import { listOpenTransactions } from '@/lib/data/transactions';
import { listSettlements } from '@/lib/data/settlements';
import { computeNetBalance } from '@/lib/money/balance';
import { formatJstDateTime, todayJstDayKey } from '@/lib/datetime';
import { formatYen } from '@/lib/format';
import { findMember, toMemberViews, type MemberView } from '@/lib/members';
import { AppHeader } from '@/components/nav/app-header';
import { Card, EmptyState, PageMain, SectionHeader } from '@/components/ui/card';
import { Avatar } from '@/components/ui/avatar';
import { ArrowRightIcon, CheckIcon, SwapIcon } from '@/components/ui/icons';
import { Yen } from '@/components/ui/yen';
import { MemberDot } from '@/components/ui/member-dot';
import { TransactionRow } from '@/features/transactions/transaction-row';
import { SettleButton, UndoSettlementButton } from '@/features/settle/settle-forms';

export const metadata: Metadata = { title: '精算' };
export const dynamic = 'force-dynamic';

export default async function SettlePage() {
  const session = await requireSession();
  const household = await getHousehold(session.familyId);

  // 自動で記録される固定費の立替も、精算の前に反映しておく
  await postDueRecurring({
    familyId: session.familyId,
    userId: session.userId,
    todayKey: todayJstDayKey(),
    context: household,
  });

  const [openTransactions, settlements] = await Promise.all([
    listOpenTransactions(session.familyId),
    listSettlements(session.familyId),
  ]);

  const members = toMemberViews(household.members, session.userId);
  const net = computeNetBalance(openTransactions, household.memberIds);
  const from = net ? findMember(members, net.fromUserId) : null;
  const to = net ? findMember(members, net.toUserId) : null;

  return (
    <>
      <AppHeader session={session} title="精算" backHref="/home" size="narrow" />
      <PageMain size="narrow">
        <div className="flex flex-col gap-6">
          {net && from && to ? (
            <Card className="px-5 pb-5 pt-6">
              <p className="text-center text-sm font-bold text-ink-soft">いま精算すると</p>
              {/* 誰から誰へ (アバターと矢印で、名前を読まなくても向きが分かるように) */}
              <div className="mt-4 flex items-start justify-center gap-3">
                <Person member={from} caption="渡す" />
                <span className="mt-3 flex h-9 items-center text-ink-faint" aria-hidden>
                  <span className="h-px w-6 bg-line" />
                  <ArrowRightIcon size={20} />
                </span>
                <Person member={to} caption="受け取る" />
              </div>
              <p className="sr-only">
                {from.label}から{to.label}へ
              </p>
              <Yen
                value={net.amount}
                className="mt-3 block text-center text-[44px] font-extrabold leading-tight tracking-tight text-ink"
              />
              <p className="mt-1 text-center text-xs text-ink-faint">
                未精算の立替{openTransactions.length}件を、お互いに差し引きした金額です
              </p>
              <div className="mt-5">
                <SettleButton
                  familyId={session.familyId}
                  label="渡したので精算済みにする"
                  confirmTitle={`${formatYen(net.amount)} を渡しましたか？`}
                  confirmMessage={`${from.label}から${to.label}へ ${formatYen(net.amount)}。\n未精算の立替${openTransactions.length}件がまとめて精算済みになります。`}
                />
              </div>
              <p className="mt-3 text-center text-xs leading-relaxed text-balance text-ink-faint">
                お金のやり取りはアプリの外（現金・送金アプリなど）で行い、終わったらこのボタンを押してください。
              </p>
            </Card>
          ) : openTransactions.length > 0 ? (
            <Card className="flex flex-col gap-4 p-5 text-center">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
                <SwapIcon size={24} />
              </span>
              <p className="text-[15px] font-semibold text-ink">
                立替{openTransactions.length}件は、お互いにちょうど相殺されています。
              </p>
              <SettleButton
                familyId={session.familyId}
                label="精算済みにする"
                confirmTitle="精算済みにしますか？"
                confirmMessage={`立替${openTransactions.length}件を精算済みにします。お金のやり取りはありません。`}
              />
            </Card>
          ) : (
            <Card>
              <EmptyState
                icon={<CheckIcon size={28} />}
                title="精算していない立替はありません"
                description="担当でない人が払った支出があると、ここに表示されます"
              />
            </Card>
          )}

          {openTransactions.length > 0 ? (
            <section>
              <SectionHeader title="未精算の立替" meta={`${openTransactions.length}件`} />
              <Card className="overflow-hidden">
                <ul className="divide-y divide-line/70">
                  {openTransactions.map((transaction) => (
                    <li key={transaction.id}>
                      <TransactionRow transaction={transaction} members={members} />
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          ) : null}

          <section>
            <SectionHeader title="これまでの精算" />
            <Card className="overflow-hidden">
              {settlements.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-ink-faint">まだ精算していません</p>
              ) : (
                <ul className="divide-y divide-line/70">
                  {settlements.map((settlement) => {
                    const payer = findMember(members, settlement.fromUserId);
                    const receiver = findMember(members, settlement.toUserId);
                    return (
                      <li key={settlement.id} className="flex items-center gap-3 px-4 py-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                          <CheckIcon size={20} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold text-ink">
                            {settlement.amount > 0 ? (
                              <>
                                <MemberDot color={payer.color} />
                                {payer.label}
                                <ArrowRightIcon size={14} className="text-ink-faint" />
                                <MemberDot color={receiver.color} />
                                {receiver.label}
                                <Yen value={settlement.amount} className="ml-1 font-bold" />
                              </>
                            ) : (
                              '相殺して精算済み'
                            )}
                          </p>
                          <p className="mt-0.5 text-xs text-ink-faint">
                            {formatJstDateTime(settlement.settledAt)}・立替{settlement.transactionIds.length}件
                          </p>
                        </div>
                        <UndoSettlementButton
                          familyId={session.familyId}
                          settlementId={settlement.id}
                        />
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </section>
        </div>
      </PageMain>
    </>
  );
}

function Person({ member, caption }: { member: MemberView; caption: string }) {
  return (
    <span className="flex w-20 flex-col items-center gap-1.5">
      <Avatar
        displayName={member.displayName}
        photoUrl={member.photoUrl}
        color={member.color}
        size="lg"
      />
      <span className="max-w-full truncate text-sm font-bold text-ink">{member.label}</span>
      <span className="-mt-1 text-[11px] font-semibold text-ink-faint">{caption}</span>
    </span>
  );
}
