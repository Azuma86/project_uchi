'use client';

import { useActionState, useState } from 'react';
import { createFamilyAction, joinFamilyAction } from '@/features/family/actions';
import { emptyFormState } from '@/lib/form-state';
import { Button } from '@/components/ui/button';
import { Field, FormError, SegmentedControl, TextInput } from '@/components/ui/field';
import { CheckIcon } from '@/components/ui/icons';

/**
 * オンボーディング (ペアの作成 / 参加)。
 *
 * useActionState を使い、JavaScript が無効でも form の POST として
 * 動作する形にしている (Progressive Enhancement)。
 *
 * 作成時に入力してもらう項目は無い。名前はサーバー側で自動的に付けるので、
 * 「つくる」を押すだけで使いはじめられる。
 */
export function OnboardingForms() {
  const [tab, setTab] = useState<'create' | 'join'>('create');
  const [createState, createAction, creating] = useActionState(createFamilyAction, emptyFormState);
  const [joinState, joinAction, joining] = useActionState(joinFamilyAction, emptyFormState);

  return (
    <div className="flex flex-col gap-5">
      <SegmentedControl
        label="はじめ方"
        value={tab}
        onChange={setTab}
        options={[
          ['create', 'ふたりをはじめる'],
          ['join', '招待コードで参加'],
        ]}
      />

      {tab === 'create' ? (
        <form action={createAction} className="flex flex-col gap-4">
          <FormError message={createState.error} />
          <ul className="flex flex-col gap-3 text-sm leading-relaxed text-ink-soft">
            <Point>家賃・光熱費・食費などの支出を、ふたりで記録できます。</Point>
            <Point>
              カテゴリごとに<strong className="font-semibold text-ink">担当</strong>
              を決めておけば、誰の負担か・立替かを自動で分けます。
            </Point>
            <Point>はじめたあとに招待コードを発行して、パートナーに送ってください。</Point>
          </ul>
          <Button type="submit" size="lg" pending={creating}>
            {creating ? '作成中…' : 'はじめる'}
          </Button>
        </form>
      ) : (
        <form action={joinAction} className="flex flex-col gap-4">
          <FormError message={joinState.error} />
          <Field
            label="招待コード"
            htmlFor="invite-code"
            required
            hint="パートナーから受け取った10桁のコード"
          >
            <TextInput
              id="invite-code"
              name="inviteCode"
              required
              maxLength={12}
              placeholder="ABCD234XYZ"
              autoCapitalize="characters"
              autoComplete="off"
              inputSize="lg"
              className="tabular text-center tracking-[0.25em] uppercase"
            />
          </Field>
          <Button type="submit" size="lg" pending={joining}>
            {joining ? '参加中…' : '参加する'}
          </Button>
        </form>
      )}
    </div>
  );
}

function Point({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <span
        aria-hidden
        className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent"
      >
        <CheckIcon size={13} strokeWidth={2.6} />
      </span>
      <span>{children}</span>
    </li>
  );
}
