'use client';

import { useActionState } from 'react';
import Link from 'next/link';
import { deleteTransactionAction, treatTransactionAction } from '@/features/transactions/actions';
import { emptyFormState } from '@/lib/form-state';
import { ButtonLink } from '@/components/ui/button';
import { ConfirmButton } from '@/components/ui/confirm-button';
import { FormError, FormSuccess } from '@/components/ui/field';
import { GiftIcon, InfoIcon, PencilIcon, TrashIcon } from '@/components/ui/icons';

/**
 * 記録の詳細画面の操作ボタン。
 *
 * 表示の出し分けはサーバーから渡された can* フラグに従うが、
 * 実際の可否は Server Action 側で必ず判定し直される。
 * よく使う「編集」を上に、取り消せない「削除」はいちばん下に離して置く。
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
      {canModify ? (
        <ButtonLink href={`/transactions/${transactionId}/edit`} variant="secondary" size="lg">
          <PencilIcon size={18} />
          編集する
        </ButtonLink>
      ) : (
        <p className="flex items-start gap-2.5 rounded-2xl bg-surface-muted px-4 py-3 text-sm leading-relaxed text-ink-soft">
          <InfoIcon size={18} className="mt-0.5 text-ink-faint" />
          <span>
            精算済みの記録は変更・削除できません。変えたいときは、
            <Link href="/settle" className="font-bold text-brand underline-offset-2 hover:underline">
              精算の画面
            </Link>
            でその精算を取り消してください。
          </span>
        </p>
      )}

      {canTreat ? (
        <form action={treatAction} className="flex flex-col gap-2">
          <input type="hidden" name="familyId" value={familyId} />
          <input type="hidden" name="transactionId" value={transactionId} />
          <FormError message={treatState.error} />
          <FormSuccess message={treatState.success} />
          <ConfirmButton
            variant="soft"
            pending={treating}
            title="おごりにしますか？"
            description={advanceLabel ?? undefined}
            confirmLabel="おごりにする"
          >
            <GiftIcon size={18} />
            {treating ? '変更中…' : 'これはおごりにする'}
          </ConfirmButton>
        </form>
      ) : null}

      {canModify ? (
        <form action={deleteAction} className="mt-4 flex flex-col gap-2">
          <input type="hidden" name="familyId" value={familyId} />
          <input type="hidden" name="transactionId" value={transactionId} />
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
      ) : null}
    </div>
  );
}
