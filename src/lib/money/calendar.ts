import { shortCategoryLabel } from '@/lib/categories';
import { buildMonthGrid, groupByJstDay, jstDayKey, type CalendarCell } from '@/lib/datetime';
import { dueDayKey, isPostedFor, needsAmountInput, pendingMonths } from '@/lib/money/recurring';
import type { CategoryId, RecurringItem, Settlement, Transaction } from '@/lib/types';

/**
 * お金のカレンダー (純粋関数)。
 * 仕様は docs/specs/2027-01-02-money-calendar.md。
 */

export type PlannedDebit = {
  item: RecurringItem;
  /** upcoming = 引き落とし日がこれから / awaitingAmount = 過ぎていて、金額の入力を待っている */
  status: 'upcoming' | 'awaitingAmount';
};

export type CalendarDay = {
  /** 固定費以外の記録 */
  spending: Transaction[];
  /** 固定費から作られた記録 */
  posted: Transaction[];
  /** まだ記録していない固定費 */
  planned: PlannedDebit[];
  settlements: Settlement[];
  /** その日に記録した金額の合計。これからの引き落としと精算額は含めない */
  total: number;
};

/**
 * その月の日ごとの内容。何も無い日は入らない。
 *
 * 過ぎた日の固定費は記録 (recurringId) だけを見る。固定費は変更の履歴を持たず、
 * 「今月はなし」や削除も残らないので、今の登録内容から計算し直すと払っていない月まで出てしまう。
 *
 * transactions と settlements には、その月の分だけを渡す。
 */
export function buildMoneyCalendar(params: {
  monthKey: string;
  todayKey: string;
  transactions: readonly Transaction[];
  recurring: readonly RecurringItem[];
  settlements: readonly Settlement[];
  memberIds: readonly string[];
}): Map<string, CalendarDay> {
  const days = new Map<string, CalendarDay>();
  const dayOf = (dayKey: string): CalendarDay => {
    const existing = days.get(dayKey);
    if (existing) return existing;
    const created: CalendarDay = { spending: [], posted: [], planned: [], settlements: [], total: 0 };
    days.set(dayKey, created);
    return created;
  };

  for (const [dayKey, list] of groupByJstDay(params.transactions)) {
    const day = dayOf(dayKey);
    day.spending = list.filter((tx) => tx.recurringId === null);
    day.posted = list.filter((tx) => tx.recurringId !== null);
    day.total = list.reduce((sum, tx) => sum + tx.amount, 0);
  }

  for (const item of params.recurring) {
    const status = plannedStatus(item, params);
    const due = dueDayKey(item, params.monthKey);
    if (due && status) dayOf(due).planned.push({ item, status });
  }

  for (const settlement of params.settlements) {
    dayOf(jstDayKey(settlement.settledAt)).settlements.push(settlement);
  }

  return days;
}

function plannedStatus(
  item: RecurringItem,
  { monthKey, todayKey, memberIds }: { monthKey: string; todayKey: string; memberIds: readonly string[] },
): PlannedDebit['status'] | null {
  const due = dueDayKey(item, monthKey);
  if (!due || !item.active || isPostedFor(item, monthKey)) return null;
  if (due > todayKey) return 'upcoming';
  return needsAmountInput(item, memberIds) && pendingMonths(item, todayKey).includes(monthKey)
    ? 'awaitingAmount'
    : null;
}

/** 長い名前は区切りの前までにする (「スマホ・光回線」→「スマホ」)。マス目には 4 文字ほどしか入らない */
function shortName(name: string): string {
  if (name.length <= 4) return name;
  const first = name.split(/[・／/（(\s]/)[0] ?? '';
  // 「車・保険料」→「車」、「2027年 車検」→「2027年」のように、何か分からなくなるときは切らない
  return first.length >= 2 && !/^[0-9０-９]/.test(first) ? first : name;
}

export type CalendarLabel =
  | { kind: 'spending' | 'posted' | 'planned'; text: string; categoryId: CategoryId }
  | { kind: 'settlement'; text: string };

/** 1 日のマス目に出すラベルの上限。種類は 4 つなので、どの種類も必ず 1 つは出せる */
export const MAX_DAY_LABELS = 4;

/** その日に使ったカテゴリ (金額の大きい順) */
export function spendingCategories(day: CalendarDay): CategoryId[] {
  const amounts = new Map<CategoryId, number>();
  for (const tx of day.spending) {
    amounts.set(tx.categoryId, (amounts.get(tx.categoryId) ?? 0) + tx.amount);
  }
  return [...amounts].sort(([, a], [, b]) => b - a).map(([categoryId]) => categoryId);
}

/**
 * マス目に出すラベル (支出 → 引き落とし → 未記録 → 精算の順) と、入りきらなかった数。
 * 支出はカテゴリごとに 1 つにまとめ、金額の大きい順に並べる。固定費は名前で出す。
 */
export function dayLabels(day: CalendarDay): { labels: CalendarLabel[]; hidden: number } {
  const all: CalendarLabel[] = [
    ...spendingCategories(day).map((categoryId) => ({
      kind: 'spending' as const,
      text: shortCategoryLabel(categoryId),
      categoryId,
    })),
    ...day.posted.map((tx) => ({
      kind: 'posted' as const,
      text: shortName(tx.memo) || shortCategoryLabel(tx.categoryId),
      categoryId: tx.categoryId,
    })),
    ...day.planned.map(({ item }) => ({
      kind: 'planned' as const,
      text: shortName(item.name),
      categoryId: item.categoryId,
    })),
    ...(day.settlements.length > 0 ? [{ kind: 'settlement' as const, text: '精算' }] : []),
  ];
  if (all.length <= MAX_DAY_LABELS) return { labels: all, hidden: 0 };

  // 種類ごとの 1 つめを先に残し、余った枠を前から埋める (精算や引き落としが「+2」に隠れないように)
  const isFirstOfKind = (label: CalendarLabel) => all.find((other) => other.kind === label.kind) === label;
  const byPriority = [...new Set([...all.filter(isFirstOfKind), ...all])];
  const kept = new Set(byPriority.slice(0, MAX_DAY_LABELS));
  return { labels: all.filter((label) => kept.has(label)), hidden: all.length - MAX_DAY_LABELS };
}

/** 日曜始まりの週ごとのマス目。前後の月だけになる週は除く */
export function calendarWeeks(monthKey: string): CalendarCell[][] {
  const cells = buildMonthGrid(monthKey);
  const weeks: CalendarCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    const week = cells.slice(i, i + 7);
    if (week.some((cell) => cell.inCurrentMonth)) weeks.push(week);
  }
  return weeks;
}
