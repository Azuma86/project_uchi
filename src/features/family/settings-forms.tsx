'use client';

import { useActionState, useState } from 'react';
import {
  leaveFamilyAction,
  regenerateInviteCodeAction,
  updateProfileAction,
} from '@/features/family/actions';
import { emptyFormState } from '@/lib/form-state';
import { Button } from '@/components/ui/button';
import { ConfirmButton } from '@/components/ui/confirm-button';
import { Field, FormError, FormSuccess, TextInput } from '@/components/ui/field';
import { CheckIcon, CopyIcon } from '@/components/ui/icons';
import { cn } from '@/lib/cn';
import { formatJstDate } from '@/lib/datetime';

/** 表示名の変更 */
export function ProfileForm({ displayName }: { displayName: string }) {
  const [state, action, pending] = useActionState(updateProfileAction, emptyFormState);
  const [value, setValue] = useState(displayName);
  return (
    <form action={action} className="flex flex-col gap-3 p-4">
      <FormError message={state.error} />
      <FormSuccess message={state.success} />
      <Field label="表示名" htmlFor="displayName" hint="パートナーの画面ではこの名前で表示されます">
        <TextInput
          id="displayName"
          name="displayName"
          required
          maxLength={30}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </Field>
      <Button type="submit" pending={pending} className="self-start">
        {pending ? '保存中…' : '保存する'}
      </Button>
    </form>
  );
}

/** 招待コードの表示と発行 (パートナーがまだ参加していないときだけ出す) */
export function InviteCodeCard({
  familyId,
  code,
  expiresAt,
}: {
  familyId: string;
  code: string | null;
  expiresAt: string | null;
}) {
  const [state, action, pending] = useActionState(regenerateInviteCodeAction, emptyFormState);
  const [copied, setCopied] = useState(false);
  const currentCode = state.data?.code ?? code;

  async function copy() {
    if (!currentCode) return;
    try {
      await navigator.clipboard.writeText(currentCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <FormError message={state.error} />

      {currentCode ? (
        <>
          <button
            type="button"
            onClick={copy}
            className="pressable group flex items-center gap-3 rounded-2xl border-2 border-dashed border-brand/35 bg-brand-soft/70 px-4 py-4 text-left hover:bg-brand-soft"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-semibold text-brand-dark/80">招待コード</span>
              <span className="tabular block text-2xl font-extrabold tracking-[0.2em] text-brand-dark">
                {currentCode}
              </span>
            </span>
            <span
              className={cn(
                'flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold',
                copied ? 'bg-accent text-on-accent' : 'bg-surface text-brand-dark shadow-card',
              )}
              aria-live="polite"
            >
              {copied ? <CheckIcon size={14} strokeWidth={2.6} /> : <CopyIcon size={14} />}
              {copied ? 'コピーしました' : 'コピー'}
            </span>
          </button>
          {expiresAt && !state.data ? (
            <p className="text-xs text-ink-faint">有効期限: {formatJstDate(expiresAt)}</p>
          ) : null}
        </>
      ) : (
        <p className="text-sm text-ink-soft">
          有効な招待コードがありません。発行してパートナーに送ってください。
        </p>
      )}

      <form action={action}>
        <input type="hidden" name="familyId" value={familyId} />
        <Button type="submit" variant={currentCode ? 'secondary' : 'primary'} size="sm" pending={pending}>
          {pending ? '発行中…' : currentCode ? 'コードを発行し直す' : '招待コードを発行する'}
        </Button>
      </form>
      <p className="text-xs leading-relaxed text-ink-faint">
        パートナーはログインしたあと「招待コードで参加」からこのコードを入力します。
        コードは7日間有効で、発行し直すと古いコードは使えなくなります。
      </p>
    </div>
  );
}

/** ペアから抜ける */
export function LeaveFamilyForm({ familyId }: { familyId: string }) {
  const [state, action, pending] = useActionState(leaveFamilyAction, emptyFormState);
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="familyId" value={familyId} />
      <FormError message={state.error} />
      <ConfirmButton
        variant="danger-ghost"
        tone="danger"
        pending={pending}
        title="ペアから抜けますか？"
        description={'これまでの記録はパートナーの画面に残ります。\nもう一度使うには招待コードが必要です。'}
        confirmLabel="ペアから抜ける"
      >
        {pending ? '処理中…' : 'ペアから抜ける'}
      </ConfirmButton>
    </form>
  );
}
