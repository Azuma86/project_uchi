import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { getTransaction } from '@/lib/data/transactions';
import { createReadUrl } from '@/lib/storage/gcs';
import { formatJstDateWithWeekday, formatJstDateTime } from '@/lib/datetime';
import { formatYen } from '@/lib/format';
import { findMember, toMemberViews } from '@/lib/members';
import { canModifyTransaction, canTreat } from '@/lib/permissions';
import { CATEGORY_EMOJI, CATEGORY_LABEL, type BurdenMode } from '@/lib/types';
import { idSchema } from '@/lib/validation/schemas';
import { AppHeader } from '@/components/nav/app-header';
import { Card } from '@/components/ui/card';
import { ButtonLink } from '@/components/ui/button';
import { SettleBadge } from '@/components/ui/badge';
import { MemberDot } from '@/components/ui/member-dot';
import { TransactionActions } from '@/features/transactions/transaction-actions';

export const metadata: Metadata = { title: '記録の詳細' };
export const dynamic = 'force-dynamic';

const BURDEN_MODE_LABEL: Record<BurdenMode, string> = {
  rule: '担当のルールどおり',
  payer: '払った人が持つ（おごり）',
  other: '払っていない方が持つ',
  split: '今回は折半',
};

export default async function TransactionDetailPage({
  params,
}: {
  params: Promise<{ transactionId: string }>;
}) {
  const session = await requireSession();
  const { transactionId } = await params;
  // URL から来る ID は Firestore のパスに使う前に形式を確かめる
  if (!idSchema.safeParse(transactionId).success) notFound();

  // familyId のスコープで取得するので、他のペアの ID を渡しても見つからない
  const [transaction, household] = await Promise.all([
    getTransaction({ familyId: session.familyId, transactionId }),
    getHousehold(session.familyId),
  ]);
  if (!transaction) notFound();

  const members = toMemberViews(household.members, session.userId);
  const payer = findMember(members, transaction.paidBy);
  const receiptUrl = transaction.receiptStoragePath
    ? await createReadUrl({
        storagePath: transaction.receiptStoragePath,
        familyId: session.familyId,
      })
    : null;

  const shareEntries = Object.entries(transaction.shares).sort(([a], [b]) =>
    a === transaction.paidBy ? -1 : b === transaction.paidBy ? 1 : 0,
  );
  const debtor = shareEntries.find(([userId]) => userId !== transaction.paidBy)?.[0];

  return (
    <>
      <AppHeader session={session} title="記録の詳細" />
      <main className="mx-auto w-full max-w-xl px-4 py-4">
        <div className="flex flex-col gap-4">
          <Card className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm text-ink-faint">
                  {CATEGORY_EMOJI[transaction.categoryId]} {CATEGORY_LABEL[transaction.categoryId]}
                </p>
                <p className="tabular mt-1 text-3xl font-bold text-ink">
                  {formatYen(transaction.amount)}
                </p>
              </div>
              <SettleBadge status={transaction.settleStatus} />
            </div>

            <dl className="mt-5 flex flex-col gap-3 text-[15px]">
              {transaction.memo ? <Row label="メモ">{transaction.memo}</Row> : null}
              <Row label="日付">{formatJstDateWithWeekday(transaction.date)}</Row>
              <Row label="払った人">
                <span className="flex items-center gap-1.5">
                  <MemberDot color={payer.color} />
                  {payer.label}
                </span>
              </Row>
              <Row label="負担">
                <ul className="flex flex-col gap-1">
                  {shareEntries.map(([userId, share]) => {
                    const member = findMember(members, userId);
                    return (
                      <li key={userId} className="flex items-center gap-1.5">
                        <MemberDot color={member.color} />
                        <span className="flex-1">{member.label}</span>
                        <span className="tabular font-medium">{formatYen(share)}</span>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-1 text-xs text-ink-faint">
                  {BURDEN_MODE_LABEL[transaction.burdenMode]}
                </p>
              </Row>
              {transaction.advance > 0 && debtor ? (
                <Row label="立替">
                  {findMember(members, debtor).label}の分 {formatYen(transaction.advance)} を
                  {payer.label}が立て替え
                  <span className="block text-xs text-ink-faint">
                    {transaction.settleStatus === 'settled' ? '精算済みです' : 'まだ精算していません'}
                  </span>
                </Row>
              ) : null}
              {transaction.recurringId ? <Row label="種類">固定費から記録</Row> : null}
              <Row label="記録">
                <span className="text-sm text-ink-soft">
                  {findMember(members, transaction.createdBy).label}・
                  {formatJstDateTime(transaction.createdAt)}
                </span>
              </Row>
            </dl>
          </Card>

          {receiptUrl ? (
            <Card className="overflow-hidden">
              <p className="border-b border-line px-4 py-2 text-sm font-medium text-ink-soft">
                レシート
              </p>
              <img src={receiptUrl} alt="レシート" className="max-h-[70vh] w-full object-contain" />
            </Card>
          ) : null}

          <TransactionActions
            familyId={session.familyId}
            transactionId={transaction.id}
            canModify={canModifyTransaction(transaction)}
            canTreat={canTreat({ userId: session.userId, tx: transaction })}
            advanceLabel={
              debtor
                ? `${findMember(members, debtor).label}の立替 ${formatYen(transaction.advance)} がなくなります。`
                : null
            }
          />

          <ButtonLink href="/transactions" variant="ghost" size="lg">
            履歴に戻る
          </ButtonLink>
        </div>
      </main>
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <dt className="w-16 shrink-0 text-sm text-ink-faint">{label}</dt>
      <dd className="min-w-0 flex-1 text-ink">{children}</dd>
    </div>
  );
}
