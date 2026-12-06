import type { Metadata } from 'next';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { postDueRecurring } from '@/lib/data/recurring';
import { listOpenTransactions } from '@/lib/data/transactions';
import { listSettlements } from '@/lib/data/settlements';
import { computeNetBalance } from '@/lib/money/balance';
import { formatJstDateTime, todayJstDayKey } from '@/lib/datetime';
import { formatYen } from '@/lib/format';
import { findMember, toMemberViews } from '@/lib/members';
import { AppHeader } from '@/components/nav/app-header';
import { Card, CardHeader, EmptyState } from '@/components/ui/card';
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
      <AppHeader session={session} title="精算" />
      <main className="mx-auto w-full max-w-xl px-4 py-4">
        <div className="flex flex-col gap-4 pb-4">
          <Card className="p-5">
            {net && from && to ? (
              <div className="flex flex-col gap-4">
                <div className="text-center">
                  <p className="text-sm text-ink-soft">いま精算すると</p>
                  <p className="mt-2 flex flex-wrap items-center justify-center gap-2 text-lg font-medium text-ink">
                    <MemberDot color={from.color} size="lg" />
                    {from.label}
                    <span className="text-ink-faint">→</span>
                    <MemberDot color={to.color} size="lg" />
                    {to.label}
                  </p>
                  <p className="tabular mt-1 text-4xl font-bold text-ink">{formatYen(net.amount)}</p>
                  <p className="mt-2 text-xs text-ink-faint">
                    未精算の立替 {openTransactions.length}件 を、お互いに差し引きした金額です
                  </p>
                </div>
                <SettleButton
                  familyId={session.familyId}
                  label="渡したので精算済みにする"
                  confirmMessage={`${from.label}から${to.label}に ${formatYen(net.amount)} を渡しましたか?\n未精算の立替 ${openTransactions.length}件 がまとめて精算済みになります。`}
                />
                <p className="text-center text-xs leading-relaxed text-balance text-ink-faint">
                  お金のやり取りはアプリの外 (現金・送金アプリなど) で行い、終わったらこのボタンを押してください。
                </p>
              </div>
            ) : openTransactions.length > 0 ? (
              <div className="flex flex-col gap-4 text-center">
                <p className="text-[15px] text-ink">
                  立替 {openTransactions.length}件 は、お互いにちょうど相殺されています。
                </p>
                <SettleButton
                  familyId={session.familyId}
                  label="精算済みにする"
                  confirmMessage={`立替 ${openTransactions.length}件 を精算済みにしますか? お金のやり取りはありません。`}
                />
              </div>
            ) : (
              <EmptyState
                icon="🎉"
                title="精算していない立替はありません"
                description="担当でない人が払った支出があると、ここに表示されます"
              />
            )}
          </Card>

          {openTransactions.length > 0 ? (
            <Card>
              <CardHeader title="未精算の立替" />
              <ul className="divide-y divide-line">
                {openTransactions.map((transaction) => (
                  <li key={transaction.id}>
                    <TransactionRow transaction={transaction} members={members} />
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="これまでの精算" />
            {settlements.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-ink-faint">まだ精算していません</p>
            ) : (
              <ul className="divide-y divide-line">
                {settlements.map((settlement) => {
                  const payer = findMember(members, settlement.fromUserId);
                  const receiver = findMember(members, settlement.toUserId);
                  return (
                    <li key={settlement.id} className="flex items-center gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-1.5 text-[15px] text-ink">
                          {settlement.amount > 0 ? (
                            <>
                              <MemberDot color={payer.color} />
                              {payer.label}
                              <span className="text-ink-faint">→</span>
                              <MemberDot color={receiver.color} />
                              {receiver.label}
                              <span className="tabular ml-1 font-semibold">
                                {formatYen(settlement.amount)}
                              </span>
                            </>
                          ) : (
                            '相殺して精算済み'
                          )}
                        </p>
                        <p className="text-xs text-ink-faint">
                          {formatJstDateTime(settlement.settledAt)}・立替 {settlement.transactionIds.length}件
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
        </div>
      </main>
    </>
  );
}
