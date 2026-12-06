'use client';

import { useActionState, useState } from 'react';
import { updateCategoryRulesAction } from '@/features/family/actions';
import { emptyFormState } from '@/lib/form-state';
import { findPartner, type MemberView } from '@/lib/members';
import { CATEGORY_EMOJI, CATEGORY_IDS, CATEGORY_LABEL, type CategoryId } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { FormError, FormSuccess } from '@/components/ui/field';
import { MemberDot, SplitDot } from '@/components/ui/member-dot';
import { cn } from '@/lib/cn';

/**
 * カテゴリごとの担当を決めるフォーム。
 * 値は「担当者の UID」または 'split' (折半)。
 * 一度決めれば、記録のたびに選ぶ必要はない (このアプリの使いやすさの要)。
 */
export function CategoryRulesForm({
  familyId,
  members,
  initialValues,
}: {
  familyId: string;
  members: MemberView[];
  /** カテゴリ → 担当者の UID または 'split' */
  initialValues: Record<CategoryId, string>;
}) {
  const [state, action, pending] = useActionState(updateCategoryRulesAction, emptyFormState);
  const [values, setValues] = useState(initialValues);
  const partner = findPartner(members);

  const options = [
    ...members.map((member) => ({
      value: member.userId,
      label: member.label,
      icon: <MemberDot color={member.color} />,
    })),
    { value: 'split', label: '折半', icon: <SplitDot /> },
  ];

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="familyId" value={familyId} />
      {CATEGORY_IDS.map((id) => (
        <input key={id} type="hidden" name={`rule_${id}`} value={values[id]} />
      ))}

      {!partner ? (
        <p className="rounded-xl border border-info/20 bg-info-soft px-3 py-2 text-sm text-info">
          パートナーが参加すると、パートナーを担当に選べるようになります。
        </p>
      ) : null}

      <ul className="flex flex-col divide-y divide-line rounded-2xl border border-line bg-surface">
        {CATEGORY_IDS.map((id) => (
          <li key={id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
            <span className="flex flex-1 items-center gap-2 text-[15px] font-medium text-ink">
              <span aria-hidden>{CATEGORY_EMOJI[id]}</span>
              {CATEGORY_LABEL[id]}
            </span>
            <div
              className="flex gap-1 rounded-xl bg-surface-muted p-1"
              role="radiogroup"
              aria-label={`${CATEGORY_LABEL[id]}の担当`}
            >
              {options.map((option) => {
                const selected = values[id] === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setValues((current) => ({ ...current, [id]: option.value }))}
                    className={cn(
                      'flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors sm:flex-none',
                      selected ? 'bg-surface text-ink shadow-sm' : 'text-ink-soft',
                    )}
                  >
                    {option.icon}
                    <span className="max-w-[7em] truncate">{option.label}</span>
                  </button>
                );
              })}
            </div>
          </li>
        ))}
      </ul>

      <FormError message={state.error} />
      <FormSuccess message={state.success} />
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? '保存中…' : '担当を保存する'}
      </Button>
      <p className="text-center text-xs leading-relaxed text-balance text-ink-faint">
        担当を変えても、これまでの記録の負担は変わりません。これからの記録から新しい担当が使われます。
      </p>
    </form>
  );
}
