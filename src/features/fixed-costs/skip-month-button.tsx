'use client';

import { useActionState } from 'react';
import { skipRecurringMonthAction } from '@/features/fixed-costs/actions';
import { emptyFormState } from '@/lib/form-state';
import { shortMonthLabel } from '@/lib/datetime';
import { ConfirmButton } from '@/components/ui/confirm-button';

/** 金額が毎回変わる固定費の「今月はなし」。支出を作らずに、その月の入力依頼を終わらせる。 */
export function SkipMonthButton({
  familyId,
  recurringId,
  name,
  month,
  isThisMonth,
}: {
  familyId: string;
  recurringId: string;
  name: string;
  month: string;
  isThisMonth: boolean;
}) {
  const [state, action, pending] = useActionState(skipRecurringMonthAction, emptyFormState);
  const monthLabel = shortMonthLabel(month);
  return (
    // 行全体に広げた「入力する」のリンクより上に置く
    <form action={action} className="relative z-10 flex flex-col items-end">
      <input type="hidden" name="familyId" value={familyId} />
      <input type="hidden" name="recurringId" value={recurringId} />
      <input type="hidden" name="month" value={month} />
      <ConfirmButton
        variant="ghost"
        size="sm"
        pending={pending}
        title={`${name}の${monthLabel}分は「なし」にしますか？`}
        description="支出は記録しません。次の引き落としの分は、またここに出ます。"
        confirmLabel="なしにする"
      >
        {isThisMonth ? '今月はなし' : `${monthLabel}はなし`}
      </ConfirmButton>
      {state.error ? (
        <p role="alert" className="mt-1 text-xs font-semibold text-danger">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
