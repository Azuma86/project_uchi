import type { ReactNode } from 'react';
import Link from 'next/link';
import type { CalendarDay, PlannedDebit } from '@/lib/money/calendar';
import type { Settlement } from '@/lib/types';
import { formatJstDateWithWeekday, jstInputToUtc } from '@/lib/datetime';
import { findMember, type MemberView } from '@/lib/members';
import { Card } from '@/components/ui/card';
import { CategoryIcon } from '@/components/ui/category-icon';
import { ArrowRightIcon, CheckIcon } from '@/components/ui/icons';
import { MemberDot } from '@/components/ui/member-dot';
import { Yen } from '@/components/ui/yen';
import { TransactionRow } from '@/features/transactions/transaction-row';

/** カレンダーで選んだ日の内訳。支出 → 引き落とし → 精算の順に並べる */
export function CalendarDayPanel({
  dayKey,
  day,
  members,
  isToday,
}: {
  dayKey: string;
  /** 何も無い日は undefined */
  day: CalendarDay | undefined;
  members: MemberView[];
  isToday: boolean;
}) {
  const records = day ? [...day.spending, ...day.posted] : [];
  return (
    <section>
      <div className="flex items-baseline justify-between px-1 pb-2">
        <h3 className="text-sm font-bold text-ink-soft">
          {formatJstDateWithWeekday(jstInputToUtc(dayKey))}
          {isToday ? <span className="ml-2 text-xs font-semibold text-ink-faint">今日</span> : null}
        </h3>
        {day && records.length > 0 ? (
          <Yen value={day.total} className="text-sm font-bold text-ink-soft" />
        ) : null}
      </div>
      <Card className="overflow-hidden">
        {day ? (
          <ul className="divide-y divide-line/70">
            {records.map((transaction) => (
              <li key={transaction.id}>
                <TransactionRow
                  transaction={transaction}
                  members={members}
                  showDate={false}
                  href={`/transactions/${transaction.id}?calendar=${dayKey}`}
                />
              </li>
            ))}
            {day.planned.map((debit) => (
              <li key={debit.item.id}>
                <PlannedRow debit={debit} members={members} />
              </li>
            ))}
            {day.settlements.map((settlement) => (
              <li key={settlement.id}>
                <SettlementRow settlement={settlement} members={members} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-6 text-center text-sm text-ink-faint">この日の記録や予定はありません</p>
        )}
      </Card>
    </section>
  );
}

function PlannedRow({ debit: { item, status }, members }: { debit: PlannedDebit; members: MemberView[] }) {
  const payer = findMember(members, item.paidBy);
  const isAwaiting = status === 'awaitingAmount';
  return (
    <PanelLink
      // 古い月から順に入力してもらうため、入力待ちは直接の入力画面ではなくホームへ送る
      href={isAwaiting ? '/home' : `/fixed-costs/${item.id}/edit`}
      icon={<CategoryIcon categoryId={item.categoryId} dotColor={payer.color} />}
      title={item.name}
      detail={isAwaiting ? '入力待ち ・ ホームで入力' : `引き落とし予定 ・ ${payer.label}の支払い`}
    >
      {item.amount !== null ? (
        <Yen value={item.amount} className="shrink-0 text-base font-bold text-ink-soft" />
      ) : (
        <span className="shrink-0 text-sm font-semibold text-ink-faint">金額未定</span>
      )}
    </PanelLink>
  );
}

function SettlementRow({ settlement, members }: { settlement: Settlement; members: MemberView[] }) {
  const from = findMember(members, settlement.fromUserId);
  const to = findMember(members, settlement.toUserId);
  return (
    <PanelLink
      href="/settle"
      icon={
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent">
          <CheckIcon size={20} />
        </span>
      }
      title="精算した"
      detail={
        settlement.amount > 0 ? (
          <span className="flex min-w-0 items-center gap-1">
            <MemberDot size="sm" color={from.color} />
            <span className="truncate">{from.label}</span>
            <ArrowRightIcon size={12} className="shrink-0" aria-label="から" role="img" aria-hidden={false} />
            <MemberDot size="sm" color={to.color} />
            <span className="truncate">{to.label}</span>
          </span>
        ) : (
          '差し引き 0 円'
        )
      }
    >
      {settlement.amount > 0 ? (
        <Yen value={settlement.amount} className="shrink-0 text-base font-bold text-ink-soft" />
      ) : null}
    </PanelLink>
  );
}

function PanelLink({
  href,
  icon,
  title,
  detail,
  children,
}: {
  href: string;
  icon: ReactNode;
  title: string;
  detail: ReactNode;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="flex min-h-[68px] items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-muted/60 active:bg-surface-muted"
    >
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold text-ink">{title}</span>
        <span className="mt-0.5 block truncate text-xs text-ink-faint">{detail}</span>
      </span>
      {children}
    </Link>
  );
}
