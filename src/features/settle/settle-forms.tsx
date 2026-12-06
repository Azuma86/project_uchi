'use client';

import { useActionState } from 'react';
import { settleAction, undoSettlementAction } from '@/features/settle/actions';
import { emptyFormState } from '@/lib/form-state';
import { Button } from '@/components/ui/button';
import { FormError, FormSuccess } from '@/components/ui/field';

/** 「精算した」ボタン。押す前に、誰が誰にいくら渡したかを確認する。 */
export function SettleButton({
  familyId,
  confirmMessage,
  label,
}: {
  familyId: string;
  confirmMessage: string;
  label: string;
}) {
  const [state, action, pending] = useActionState(settleAction, emptyFormState);
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (!window.confirm(confirmMessage)) event.preventDefault();
      }}
      className="flex flex-col gap-2"
    >
      <input type="hidden" name="familyId" value={familyId} />
      <FormError message={state.error} />
      <FormSuccess message={state.success} />
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? '記録中…' : label}
      </Button>
    </form>
  );
}

/** 精算の取り消し (含まれていた立替が未精算に戻る) */
export function UndoSettlementButton({
  familyId,
  settlementId,
}: {
  familyId: string;
  settlementId: string;
}) {
  const [state, action, pending] = useActionState(undoSettlementAction, emptyFormState);
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (
          !window.confirm(
            'この精算を取り消しますか?\n含まれていた立替が未精算に戻り、記録を編集できるようになります。',
          )
        ) {
          event.preventDefault();
        }
      }}
      className="flex flex-col items-end gap-1"
    >
      <input type="hidden" name="familyId" value={familyId} />
      <input type="hidden" name="settlementId" value={settlementId} />
      <Button type="submit" variant="ghost" size="sm" disabled={pending}>
        {pending ? '取り消し中…' : '取り消す'}
      </Button>
      <FormError message={state.error} />
    </form>
  );
}
