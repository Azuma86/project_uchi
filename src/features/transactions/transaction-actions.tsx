'use client';

import { useActionState } from 'react';
import Link from 'next/link';
import { deleteTransactionAction, treatTransactionAction } from '@/features/transactions/actions';
import { emptyFormState } from '@/lib/form-state';
import { Button, ButtonLink } from '@/components/ui/button';
import { FormError, FormSuccess } from '@/components/ui/field';

/**
 * 記録の詳細画面の操作ボタン。
 *
 * 表示の出し分けはサーバーから渡された can* フラグに従うが、
 * 実際の可否は Server Action 側で必ず判定し直される。
 */
export function TransactionActions({
  familyId,
  transactionId,
  canModify,
  canTreat,
  advanceLabel,
}: {
  familyId: string;
  transactionId: string;
  canModify: boolean;
  canTreat: boolean;
  /** 「パートナーの立替 ¥3,240 がなくなります」のような説明 */
  advanceLabel: string | null;
}) {
  const [treatState, treatAction, treating] = useActionState(
    treatTransactionAction,
    emptyFormState,
  );
  const [deleteState, deleteAction, deleting] = useActionState(
    deleteTransactionAction,
    emptyFormState,
  );

  return (
    <div className="flex flex-col gap-3">
      {canTreat ? (
        <form
          action={treatAction}
          onSubmit={(event) => {
            if (!window.confirm(`おごりにしますか?\n${advanceLabel ?? ''}`)) event.preventDefault();
          }}
          className="flex flex-col gap-2"
        >
          <input type="hidden" name="familyId" value={familyId} />
          <input type="hidden" name="transactionId" value={transactionId} />
          <FormError message={treatState.error} />
          <FormSuccess message={treatState.success} />
          <Button type="submit" variant="secondary" size="lg" disabled={treating}>
            {treating ? '変更中…' : '🎁 これはおごりにする'}
          </Button>
        </form>
      ) : null}

      {canModify ? (
        <>
          <ButtonLink href={`/transactions/${transactionId}/edit`} variant="secondary" size="lg">
            編集する
          </ButtonLink>
          <form
            action={deleteAction}
            onSubmit={(event) => {
              if (!window.confirm('この記録を削除しますか? 元には戻せません。')) {
                event.preventDefault();
              }
            }}
            className="flex flex-col gap-2"
          >
            <input type="hidden" name="familyId" value={familyId} />
            <input type="hidden" name="transactionId" value={transactionId} />
            <FormError message={deleteState.error} />
            <Button type="submit" variant="danger" size="lg" disabled={deleting}>
              {deleting ? '削除中…' : '削除する'}
            </Button>
          </form>
        </>
      ) : (
        <p className="rounded-xl border border-line bg-surface px-4 py-3 text-sm leading-relaxed text-ink-soft">
          精算済みの記録は変更・削除できません。変えたいときは、
          <Link href="/settle" className="font-medium text-brand underline-offset-2 hover:underline">
            精算の画面
          </Link>
          でその精算を取り消してください。
        </p>
      )}
    </div>
  );
}
