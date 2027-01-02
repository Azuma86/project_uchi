import {
  addDaysToDayKey,
  daysInMonthKey,
  isValidMonthKey,
  jstMonthKey,
  monthKeyOfDayKey,
  shiftMonthKey,
} from '@/lib/datetime';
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
 * 自動では記録できず、ホームで金額を入力してもらう固定費か
 * (金額が毎回変わるもの、支払う人がペアから抜けたもの)。
 */
export function needsAmountInput(
  item: Pick<RecurringItem, 'amount' | 'paidBy'>,
  memberIds: readonly string[],
): boolean {
  return item.amount === null || !memberIds.includes(item.paidBy);
}

/** さかのぼって記録する月数の上限 (今月は数えない) */
export const MAX_CATCH_UP_MONTHS = 12;

/**
 * 引き落とし日を過ぎていて、まだ記録していない月 (古い順)。
 * 金額が決まっているものは自動で記録し、決まっていないものは古い月から入力を促す。
 *
 * 自動の記録は画面を開いたときにだけ動くので、引き落とし日のあと誰も開かないまま
 * 月が変わることがある。今月だけでなく、最後に記録した月の翌月から順に見て取りこぼさない。
 * lastPostedMonth が無い (一度も記録していない) ものは、登録した月から見る。
 */
export function pendingMonths(
  item: Pick<RecurringItem, 'active' | 'lastPostedMonth' | 'createdAt'> & Schedule,
  todayKey: string,
): string[] {
  if (!item.active) return [];
  const thisMonth = monthKeyOfDayKey(todayKey);
  const oldest = shiftMonthKey(thisMonth, -MAX_CATCH_UP_MONTHS);
  const next = item.lastPostedMonth
    ? shiftMonthKey(item.lastPostedMonth, 1)
    : jstMonthKey(item.createdAt);

  const months: string[] = [];
  for (
    let monthKey = next > oldest ? next : oldest;
    monthKey <= thisMonth;
    monthKey = shiftMonthKey(monthKey, 1)
  ) {
    const due = dueDayKey(item, monthKey);
    if (due && due <= todayKey) months.push(monthKey);
  }
  return months;
}

/** 自動・手入力のどちらで記録しても同じ ID になるので、1 か月分は 1 件しか作れない */
export function recurringTransactionId(recurringId: string, monthKey: string): string {
  return `rec_${recurringId}_${monthKey}`;
}

/** 固定費から作られた記録の ID から「どの月の分か」を取り出す。固定費の記録でなければ null */
export function recurringMonthOfTransactionId(
  transactionId: string,
  recurringId: string | null,
): string | null {
  if (!recurringId) return null;
  const month = transactionId.slice(-7);
  return isValidMonthKey(month) && transactionId === recurringTransactionId(recurringId, month)
    ? month
    : null;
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
 * 登録したときの lastPostedMonth。返した月の翌月の分から記録される。
 *
 * 引き落とし日を過ぎてから登録した固定費は、今月分をすでに手で記録している
 * ことが多いので、ユーザーが「今月分も記録する」を選んだときだけ今月から記録する。
 */
export function initialLastPostedMonth(
  item: Schedule,
  todayKey: string,
  postThisMonth: boolean,
): string {
  const thisMonth = monthKeyOfDayKey(todayKey);
  const due = dueDayKey(item, thisMonth);
  const alreadyDue = due !== null && due <= todayKey;
  return alreadyDue && !postThisMonth ? thisMonth : shiftMonthKey(thisMonth, -1);
}

type Editable = Pick<RecurringItem, 'active' | 'amount'> & Schedule;

/** 編集で、記録する月の数え方が変わるか */
function editKind(current: Editable, next: Editable) {
  return {
    resumed: !current.active && next.active,
    stopped: current.active && !next.active,
    rescheduled: current.frequency !== next.frequency || current.month !== next.month,
    amountFixed: current.amount === null && next.amount !== null,
  };
}

/**
 * 固定費を編集したあとの lastPostedMonth。
 *
 * 止めていた間の分や、頻度・月を変える前の分までさかのぼって記録しないように、
 * 再開したときと頻度・月を変えたときは、いま登録し直したのと同じに扱う
 * (今月の引き落とし日を過ぎていたら来月から、まだなら今月から)。
 */
export function lastPostedMonthAfterEdit(
  current: Pick<RecurringItem, 'lastPostedMonth'> & Editable,
  next: Editable,
  todayKey: string,
): string | null {
  const { resumed, rescheduled } = editKind(current, next);
  if (!resumed && !rescheduled) return current.lastPostedMonth;
  const restarted = initialLastPostedMonth(next, todayKey, false);
  return current.lastPostedMonth && current.lastPostedMonth > restarted
    ? current.lastPostedMonth
    : restarted;
}

/**
 * 金額が入力待ちのまま残っている先月以前の月のうち、この編集で行き場がなくなる最初の月。
 *
 * 金額を固定にすると過去の月まで新しい金額で記録され、止めたり頻度を変えたりすると
 * 入力の依頼が黙って消える。どちらも避けるため、先に入力か「なし」をしてもらう。
 */
export function unresolvedMonthBeforeEdit(
  current: Pick<RecurringItem, 'lastPostedMonth' | 'createdAt'> & Editable,
  next: Editable,
  todayKey: string,
): string | null {
  if (current.amount !== null) return null;
  const { stopped, rescheduled, amountFixed } = editKind(current, next);
  if (!stopped && !rescheduled && !amountFixed) return null;
  const oldest = pendingMonths(current, todayKey)[0];
  return oldest && oldest < monthKeyOfDayKey(todayKey) ? oldest : null;
}
