import { shortCategoryLabel } from '@/lib/categories';
import { WEEKDAY_LABELS, monthKeyOfDayKey } from '@/lib/datetime';
import type { MemberView } from '@/lib/members';
import {
  buildMoneyCalendar,
  calendarWeeks,
  dayLabels,
  spendingCategories,
  type CalendarDay,
  type PlannedDebit,
} from '@/lib/money/calendar';
import type { RecurringItem, Settlement, Transaction } from '@/lib/types';
import { CalendarDayPanel } from '@/features/transactions/calendar-day-panel';
import { MonthCalendar } from '@/features/transactions/month-calendar';


/** 履歴の「カレンダー」。日ごとの内訳までサーバーで描いて、選ぶ操作だけをクライアントに渡す */
export function CalendarView({
  monthKey,
  todayKey,
  transactions,
  recurring,
  settlements,
  members,
}: {
  monthKey: string;
  todayKey: string;
  transactions: Transaction[];
  recurring: RecurringItem[];
  settlements: Settlement[];
  members: MemberView[];
}) {
  const days = buildMoneyCalendar({
    monthKey,
    todayKey,
    transactions,
    recurring,
    settlements,
    memberIds: members.map((member) => member.userId),
  });

  const weeks = calendarWeeks(monthKey).map((week) =>
    week.map(({ dayKey, dayOfMonth, inCurrentMonth, isToday, weekday }) => {
      const day = days.get(dayKey);
      const ariaLabel = [
        `${Number(dayKey.slice(5, 7))}月${dayOfMonth}日 ${WEEKDAY_LABELS[weekday]}曜日`,
        ...contentLabels(day),
      ].join('、');
      return {
        dayKey,
        dayOfMonth,
        inCurrentMonth,
        isToday,
        ariaLabel,
        summary: summaryOf(ariaLabel, day),
        ...(day ? dayLabels(day) : { labels: [], hidden: 0 }),
        panel: inCurrentMonth ? (
          <CalendarDayPanel dayKey={dayKey} day={day} members={members} isToday={isToday} />
        ) : null,
      };
    }),
  );

  return <MonthCalendar weeks={weeks} defaultDay={monthKeyOfDayKey(todayKey) === monthKey ? todayKey : null} />;
}

/**
 * その日の中身を言葉にしたもの (読み上げ用)。
 * 目で見るラベルと同じことが、日を選ばなくても分かるように名前まで入れる。
 * 過ぎた日の入力待ちは「予定」ではないので言い分ける。
 */
function contentLabels(day: CalendarDay | undefined): string[] {
  if (!day) return [];
  const plannedNames = (status: PlannedDebit['status']) =>
    day.planned.filter((debit) => debit.status === status).map(({ item }) => item.name);
  const groups: [string, string[]][] = [
    ['支出', spendingCategories(day).map(shortCategoryLabel)],
    ['引き落とし', day.posted.map((tx) => tx.memo || shortCategoryLabel(tx.categoryId))],
    ['引き落とし予定', plannedNames('upcoming')],
    ['金額の入力待ち', plannedNames('awaitingAmount')],
  ];
  return [
    ...groups.filter(([, names]) => names.length > 0).map(([kind, names]) => `${kind} ${names.join('と')}`),
    ...(day.settlements.length > 0 ? ['精算あり'] : []),
  ];
}

/** 選んだときに読み上げる文。合計は、画面と同じく記録がある日だけ付ける */
function summaryOf(ariaLabel: string, day: CalendarDay | undefined): string {
  if (!day) return `${ariaLabel}、記録や予定はありません`;
  if (day.spending.length + day.posted.length === 0) return ariaLabel;
  return `${ariaLabel}、合計${day.total.toLocaleString('ja-JP')}円`;
}
