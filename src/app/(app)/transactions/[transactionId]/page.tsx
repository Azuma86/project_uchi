import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { getTransaction } from '@/lib/data/transactions';
import { createReadUrl } from '@/lib/storage/gcs';
import {
  formatJstDateWithWeekday,
  formatJstDateTime,
  isValidDayKey,
  monthKeyOfDayKey,
} from '@/lib/datetime';
import { formatYen } from '@/lib/format';
import { colorClass, findMember, toMemberViews } from '@/lib/members';
import { canModifyTransaction, canTreat } from '@/lib/permissions';
import { CATEGORY_LABEL, type BurdenMode } from '@/lib/types';
import { idSchema } from '@/lib/validation/schemas';
import { AppHeader } from '@/components/nav/app-header';
import { Card, PageMain, SectionHeader } from '@/components/ui/card';
import { Avatar } from '@/components/ui/avatar';
import { Chip, SettleBadge } from '@/components/ui/badge';
import { CategoryIcon } from '@/components/ui/category-icon';
import { RepeatIcon, SwapIcon } from '@/components/ui/icons';
import { Yen } from '@/components/ui/yen';
import { MemberDot } from '@/components/ui/member-dot';
import { Comments } from '@/features/transactions/comments';
import { TransactionActions } from '@/features/transactions/transaction-actions';
import { cn } from '@/lib/cn';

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
  searchParams,
}: {
  params: Promise<{ transactionId: string }>;
  searchParams: Promise<{ calendar?: string | string[] }>;
}) {
  const session = await requireSession();
  const { transactionId } = await params;
  // カレンダーから開いたときは、選んでいた日に戻る
  const { calendar } = await searchParams;
  const backHref =
    typeof calendar === 'string' && isValidDayKey(calendar)
      ? `/transactions?view=calendar&month=${monthKeyOfDayKey(calendar)}&day=${calendar}`
      : '/transactions';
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

  const shareTotal = shareEntries.reduce((sum, [, share]) => sum + share, 0);

  return (
    <>
      <AppHeader session={session} title="記録の詳細" backHref={backHref} size="narrow" />
      <PageMain size="narrow">
        <div className="flex flex-col gap-5">
          {/* 何にいくら */}
          <Card className="flex flex-col items-center px-5 pb-6 pt-7 text-center">
            <CategoryIcon categoryId={transaction.categoryId} size="lg" />
            <p className="mt-3 max-w-full truncate text-[15px] font-semibold text-ink-soft">
              {transaction.memo || CATEGORY_LABEL[transaction.categoryId]}
            </p>
            <Yen
              value={transaction.amount}
              className="mt-1 text-[40px] font-extrabold leading-tight tracking-tight text-ink"
            />
            <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
              <Chip>{CATEGORY_LABEL[transaction.categoryId]}</Chip>
              {transaction.recurringId ? (
                <Chip tone="brand">
                  <RepeatIcon size={12} strokeWidth={2.2} />
                  固定費
                </Chip>
              ) : null}
              <SettleBadge status={transaction.settleStatus} />
            </div>
          </Card>

          {/* 誰の負担か */}
          <section>
            <SectionHeader title="負担の内訳" meta={BURDEN_MODE_LABEL[transaction.burdenMode]} />
            <Card className="flex flex-col gap-4 p-4">
              {shareTotal > 0 ? (
                <div className="flex h-2.5 gap-[3px] overflow-hidden rounded-full bg-surface-muted" aria-hidden>
                  {shareEntries.map(([userId, share]) =>
                    share > 0 ? (
                      <span
                        key={userId}
                        className={cn('h-full rounded-full', colorClass(findMember(members, userId).color).solid)}
                        style={{ width: `${(share / shareTotal) * 100}%` }}
                      />
                    ) : null,
                  )}
                </div>
              ) : null}
              <ul className="flex flex-col gap-2.5">
                {shareEntries.map(([userId, share]) => {
                  const member = findMember(members, userId);
                  return (
                    <li key={userId} className="flex items-center gap-2.5">
                      <Avatar
                        displayName={member.displayName}
                        photoUrl={member.photoUrl}
                        color={member.color}
                        size="sm"
                      />
                      <span className="flex-1 text-[15px] font-semibold text-ink">
                        {member.label}
                        {userId === transaction.paidBy ? (
                          <span className="ml-1.5 text-xs font-semibold text-ink-faint">払った人</span>
                        ) : null}
                      </span>
                      <Yen value={share} className="text-base font-bold text-ink" />
                    </li>
                  );
                })}
              </ul>
              {transaction.advance > 0 && debtor ? (
                <div
                  className={cn(
                    'flex items-start gap-2.5 rounded-xl px-3 py-2.5 text-sm leading-relaxed',
                    transaction.settleStatus === 'settled'
                      ? 'bg-surface-muted text-ink-soft'
                      : 'bg-warn-soft text-warn',
                  )}
                >
                  <SwapIcon size={18} className="mt-0.5" />
                  <p>
                    <span className="font-bold">
                      {findMember(members, debtor).label}の分 {formatYen(transaction.advance)} を
                      {payer.label}が立て替え
                    </span>
                    <span className="block text-xs opacity-90">
                      {transaction.settleStatus === 'settled' ? '精算済みです' : 'まだ精算していません'}
                    </span>
                  </p>
                </div>
              ) : null}
            </Card>
          </section>

          {/* ひとこと (ひとりのときは、過去のやり取りがあるときだけ) */}
          {members.length > 1 || transaction.comments.length > 0 ? (
            <Comments
              familyId={session.familyId}
              transactionId={transaction.id}
              comments={transaction.comments}
              members={members}
              selfId={session.userId}
              unread={transaction.commentUnreadBy.includes(session.userId)}
            />
          ) : null}

          {/* そのほかの情報 */}
          <Card as="div" className="px-4">
            <dl className="divide-y divide-line/70 text-[15px]">
              <Row label="日付">{formatJstDateWithWeekday(transaction.date)}</Row>
              <Row label="払った人">
                <span className="inline-flex items-center gap-1.5">
                  <MemberDot color={payer.color} />
                  {payer.label}
                </span>
              </Row>
              {transaction.memo ? <Row label="メモ">{transaction.memo}</Row> : null}
              <Row label="記録">
                <span className="text-sm text-ink-soft">
                  {findMember(members, transaction.createdBy).label}・
                  {formatJstDateTime(transaction.createdAt)}
                </span>
              </Row>
            </dl>
          </Card>

          {receiptUrl ? (
            <section>
              <SectionHeader title="レシート" />
              <Card className="overflow-hidden">
                <img src={receiptUrl} alt="レシート" className="max-h-[70vh] w-full object-contain" />
              </Card>
            </section>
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
        </div>
      </PageMain>
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-[52px] items-center gap-4 py-2.5">
      <dt className="w-16 shrink-0 text-sm font-semibold text-ink-faint">{label}</dt>
      <dd className="min-w-0 flex-1 text-right text-ink">{children}</dd>
    </div>
  );
}
