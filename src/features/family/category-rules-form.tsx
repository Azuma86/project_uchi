'use client';

import { useActionState, useState } from 'react';
import { updateCategoryRulesAction } from '@/features/family/actions';
import { emptyFormState } from '@/lib/form-state';
import { findPartner, type MemberView } from '@/lib/members';
import { CATEGORY_IDS, CATEGORY_LABEL, type CategoryId } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { FormError, FormSuccess } from '@/components/ui/field';
import { MemberDot, SplitDot } from '@/components/ui/member-dot';
import { CategoryIcon } from '@/components/ui/category-icon';
import { InfoIcon } from '@/components/ui/icons';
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
        <p className="flex items-start gap-2 rounded-xl bg-info-soft px-3.5 py-2.5 text-sm text-info">
          <InfoIcon size={18} className="mt-px" />
          パートナーが参加すると、パートナーを担当に選べるようになります。
        </p>
      ) : null}

      <ul className="flex flex-col divide-y divide-line/70 overflow-hidden rounded-card border border-line/70 bg-surface shadow-card">
        {CATEGORY_IDS.map((id) => (
          <li key={id} className="flex items-center gap-3 px-3 py-2.5 sm:px-4">
            <CategoryIcon categoryId={id} size="sm" />
            <span className="min-w-0 flex-1 text-[15px] font-semibold leading-tight text-ink [word-break:keep-all]">
              {/* 「外食・デート」が「デ／ート」で切れないよう、「・」の後ろでだけ折り返せるようにする */}
              {CATEGORY_LABEL[id].replace(/・/g, '・\u200b')}
            </span>
            <div
              className="flex shrink-0 gap-0.5 rounded-xl bg-surface-muted p-1"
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
                      'flex min-h-[38px] items-center justify-center gap-1 rounded-lg px-2 text-[13px] font-bold transition-all sm:px-3',
                      selected ? 'bg-surface text-ink shadow-card' : 'text-ink-faint hover:text-ink-soft',
                    )}
                  >
                    <span className={cn('flex', !selected && 'opacity-50')}>{option.icon}</span>
                    <span className="max-w-[4.5em] truncate sm:max-w-[7em]">{option.label}</span>
                  </button>
                );
              })}
            </div>
          </li>
        ))}
      </ul>

      <p className="px-1 text-xs leading-relaxed text-balance text-ink-faint">
        担当を変えても、これまでの記録の負担は変わりません。これからの記録から新しい担当が使われます。
      </p>

      {/* 保存ボタンは下に固定 (12 行あってもスクロールせずに押せるように) */}
      <div className="sticky bottom-[calc(76px+env(safe-area-inset-bottom))] z-10 flex flex-col gap-2 md:bottom-4">
        <FormError message={state.error} />
        <FormSuccess message={state.success} />
        <Button type="submit" size="lg" pending={pending}>
          {pending ? '保存中…' : '担当を保存する'}
        </Button>
      </div>
    </form>
  );
}
