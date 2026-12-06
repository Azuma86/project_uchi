'use client';

import { useActionState } from 'react';
import { deletePersonalExpenseAction } from '@/features/personal/actions';
import { emptyFormState } from '@/lib/form-state';
import { ButtonLink } from '@/components/ui/button';
import { ConfirmButton } from '@/components/ui/confirm-button';
import { FormError } from '@/components/ui/field';
import { PencilIcon, TrashIcon } from '@/components/ui/icons';

/** 自分だけの記録の詳細画面の操作。編集を上に、取り消せない削除はいちばん下に離して置く */
export function PersonalExpenseActions({ expenseId }: { expenseId: string }) {
  const [deleteState, deleteAction, deleting] = useActionState(
    deletePersonalExpenseAction,
    emptyFormState,
  );

  return (
    <div className="flex flex-col gap-3">
      <ButtonLink href={`/me/${expenseId}/edit`} variant="secondary" size="lg">
        <PencilIcon size={18} />
        編集する
      </ButtonLink>

      <form action={deleteAction} className="mt-4 flex flex-col gap-2">
        <input type="hidden" name="expenseId" value={expenseId} />
        <FormError message={deleteState.error} />
        <ConfirmButton
          variant="danger-ghost"
          tone="danger"
          pending={deleting}
          title="この記録を削除しますか？"
          description="削除すると元には戻せません。"
          confirmLabel="削除する"
        >
          <TrashIcon size={18} />
          {deleting ? '削除中…' : 'この記録を削除'}
        </ConfirmButton>
      </form>
    </div>
  );
}
