import { addDaysToDayKey, daysInMonthKey, monthKeyOfDayKey, shiftMonthKey } from '@/lib/datetime';
import type { RecurringItem } from '@/lib/types';

/**
 * 固定費の引き落とし日の計算 (純粋関数)。
 * 日付はすべて JST の日付キー ("2026-12-27") と年月キー ("2026-12") で扱う。
 */

type Schedule = Pick<RecurringItem, 'frequency' | 'dayOfMonth' | 'month'>;

/**
 * その月の引き落とし日。その月に引き落としが無ければ null。
 * 31 日指定で 30 日までの月なら月末 (30 日) にする。
 */
export function dueDayKey(item: Schedule, monthKey: string): string | null {
  if (item.frequency === 'yearly') {
    const month = Number(monthKey.slice(5, 7));
    if (item.month !== month) return null;
  }
  const day = Math.min(Math.max(1, item.dayOfMonth), daysInMonthKey(monthKey));
  return `${monthKey}-${String(day).padStart(2, '0')}`;
}

/** その月の分をもう記録したか */
export function isPostedFor(item: Pick<RecurringItem, 'lastPostedMonth'>, monthKey: string): boolean {
  return item.lastPostedMonth !== null && item.lastPostedMonth >= monthKey;
}

/**
 * 今日の時点で記録すべき (引き落とし日を過ぎていて、まだ記録していない) か。
 * 金額が決まっているものは自動で記録し、決まっていないものは入力を促す。
 */
export function isDueToday(
  item: Pick<RecurringItem, 'active' | 'lastPostedMonth'> & Schedule,
  todayKey: string,
): boolean {
  if (!item.active) return false;
  const monthKey = monthKeyOfDayKey(todayKey);
  const due = dueDayKey(item, monthKey);
  if (!due || due > todayKey) return false;
  return !isPostedFor(item, monthKey);
}

export type UpcomingPayment<T> = { item: T; dueDate: string };

/**
 * 今日より後、withinDays 日以内の引き落とし (ホームの「近いうちの引き落とし」)。
 * 月をまたぐ場合 (12/28 から 7 日以内 = 1/4 まで) も拾うため、今月と来月を見る。
 */
export function upcomingPayments<
  T extends Pick<RecurringItem, 'active' | 'lastPostedMonth'> & Schedule,
>(items: readonly T[], todayKey: string, withinDays: number): UpcomingPayment<T>[] {
  const limit = addDaysToDayKey(todayKey, withinDays);
  const thisMonth = monthKeyOfDayKey(todayKey);
  const months = [thisMonth, shiftMonthKey(thisMonth, 1)];
  const result: UpcomingPayment<T>[] = [];

  for (const item of items) {
    if (!item.active) continue;
    for (const monthKey of months) {
      const due = dueDayKey(item, monthKey);
      if (!due || due <= todayKey || due > limit) continue;
      if (isPostedFor(item, monthKey)) continue;
      result.push({ item, dueDate: due });
    }
  }
  return result.sort((x, y) => x.dueDate.localeCompare(y.dueDate));
}

/** 1 年あたりの金額 (金額が毎回変わるものは null) */
export function annualAmount(item: Pick<RecurringItem, 'amount' | 'frequency'>): number | null {
  if (item.amount === null) return null;
  return item.frequency === 'monthly' ? item.amount * 12 : item.amount;
}

/**
 * 登録した月の分を記録済みとして扱うかどうか。
 * 引き落とし日を過ぎてから登録した固定費は、今月分をすでに手で記録している
 * ことが多いので、ユーザーが「今月分も記録する」を選んだときだけ今月から記録する。
 */
export function initialLastPostedMonth(
  item: Schedule,
  todayKey: string,
  postThisMonth: boolean,
): string | null {
  const monthKey = monthKeyOfDayKey(todayKey);
  const due = dueDayKey(item, monthKey);
  if (!due || due > todayKey) return null;
  return postThisMonth ? null : monthKey;
}
