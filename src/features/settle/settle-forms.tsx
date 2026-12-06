'use client';

import { useActionState } from 'react';
import { settleAction, undoSettlementAction } from '@/features/settle/actions';
import { emptyFormState } from '@/lib/form-state';
import { ConfirmButton } from '@/components/ui/confirm-button';
import { FormError, FormSuccess } from '@/components/ui/field';

/** 「精算した」ボタン。押す前に、誰が誰にいくら渡したかを確認する。 */
export function SettleButton({
  familyId,
  confirmTitle,
  confirmMessage,
  label,
}: {
  familyId: string;
  confirmTitle: string;
  confirmMessage: string;
  label: string;
}) {
  const [state, action, pending] = useActionState(settleAction, emptyFormState);
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="familyId" value={familyId} />
      <FormError message={state.error} />
      <FormSuccess message={state.success} />
      <ConfirmButton
        variant="primary"
        pending={pending}
        title={confirmTitle}
        description={confirmMessage}
        confirmLabel="精算済みにする"
      >
        {pending ? '記録中…' : label}
      </ConfirmButton>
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
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="familyId" value={familyId} />
      <input type="hidden" name="settlementId" value={settlementId} />
      <ConfirmButton
        variant="ghost"
        size="sm"
        tone="danger"
        pending={pending}
        title="この精算を取り消しますか？"
        description="含まれていた立替が未精算に戻り、記録を編集できるようになります。"
        confirmLabel="取り消す"
      >
        {pending ? '取り消し中…' : '取り消す'}
      </ConfirmButton>
      <FormError message={state.error} />
    </form>
  );
}
