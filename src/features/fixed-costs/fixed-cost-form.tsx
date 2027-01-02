'use client';

import { useActionState, useState } from 'react';
import {
  createRecurringAction,
  deleteRecurringAction,
  updateRecurringAction,
} from '@/features/fixed-costs/actions';
import { emptyFormState } from '@/lib/form-state';
import { findPartner, type MemberView } from '@/lib/members';
import {
  CATEGORY_EMOJI,
  RECURRING_FREQUENCY_LABEL,
  type CategoryId,
  type RecurringFrequency,
  type RecurringItem,
} from '@/lib/types';
import { Button } from '@/components/ui/button';
import { ConfirmButton } from '@/components/ui/confirm-button';
import { Field, FormError, Select, TextInput, choiceClass } from '@/components/ui/field';
import { TrashIcon } from '@/components/ui/icons';
import { MemberDot } from '@/components/ui/member-dot';
import { cn } from '@/lib/cn';
import { breakableCategoryLabel, pickableCategoryIds } from '@/lib/categories';

/**
 * 固定費の登録・編集フォーム。
 * 金額を空欄にすると「毎回入力する」固定費になり、引き落とし日にホームで入力を促す。
 */
export function FixedCostForm({
  familyId,
  members,
  selfId,
  defaultMonth,
  visibleCategoryIds,
  item,
}: {
  familyId: string;
  members: MemberView[];
  selfId: string;
  /** ペアが記録画面に出すと決めたカテゴリ */
  visibleCategoryIds: CategoryId[];
  /** 毎年の固定費を選んだときの初期の月 (JST の今月。サーバーで決めて渡す) */
  defaultMonth: number;
  item?: RecurringItem;
}) {
  const isEdit = Boolean(item);
  const [state, action, pending] = useActionState(
    isEdit ? updateRecurringAction : createRecurringAction,
    emptyFormState,
  );

  // React 19 のフォームは送信後に入力欄を初期値へ戻すため、
  // エラーで差し戻したときに入力が消えないよう、すべて state で持つ
  const [name, setName] = useState(item?.name ?? '');
  const [amount, setAmount] = useState(item?.amount !== null && item ? String(item.amount) : '');
  // 新規の初期値は家賃。家賃を隠しているペアには、表示中の先頭を選んでおく
  const [categoryId, setCategoryId] = useState<CategoryId>(
    () =>
      item?.categoryId ??
      (visibleCategoryIds.includes('rent') ? 'rent' : (visibleCategoryIds[0] ?? 'other')),
  );
  // 編集中の固定費のカテゴリが隠されていても、選んだ状態が見えるよう並べる
  const categoryChoices = pickableCategoryIds(visibleCategoryIds, item?.categoryId);
  const [paidBy, setPaidBy] = useState(item?.paidBy ?? selfId);
  const [frequency, setFrequency] = useState<RecurringFrequency>(item?.frequency ?? 'monthly');
  const [dayOfMonth, setDayOfMonth] = useState(String(item?.dayOfMonth ?? 27));
  const [month, setMonth] = useState(String(item?.month ?? defaultMonth));
  const [active, setActive] = useState(item?.active ?? true);
  const [postThisMonth, setPostThisMonth] = useState(false);
  const partner = findPartner(members);

  return (
    <div className="flex flex-col gap-6">
      <form action={action} className="flex flex-col gap-5">
        <input type="hidden" name="familyId" value={familyId} />
        {item ? <input type="hidden" name="recurringId" value={item.id} /> : null}
        <input type="hidden" name="paidBy" value={paidBy} />
        <input type="hidden" name="frequency" value={frequency} />
        <input type="hidden" name="categoryId" value={categoryId} />

        <div className="flex flex-col gap-5 rounded-card border border-line/70 bg-surface p-4 shadow-card">
          <Field label="名前" htmlFor="name" required>
            <TextInput
              id="name"
              name="name"
              required
              maxLength={40}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例：家賃、電気代、Netflix"
            />
          </Field>

          <Field
            label="金額"
            htmlFor="amount"
            hint="電気代など毎月金額が変わるものは空欄にしてください。引き落とし日に入力をお願いします。"
          >
            <div className="relative">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-lg font-semibold text-ink-faint">
                ¥
              </span>
              <TextInput
                id="amount"
                name="amount"
                inputMode="numeric"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="空欄 = 毎回入力する"
                inputSize="lg"
                className="tabular pl-8 placeholder:text-base placeholder:font-normal"
              />
            </div>
          </Field>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 px-1 text-sm font-semibold text-ink-soft">
            カテゴリ<span className="ml-1 text-danger" aria-hidden>*</span>
          </legend>
          <div className="grid grid-cols-4 gap-2">
            {categoryChoices.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setCategoryId(id)}
                aria-pressed={categoryId === id}
                className={cn(
                  'flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-2xl px-1 py-1.5 text-[11px] leading-tight sm:text-xs',
                  choiceClass(categoryId === id),
                )}
              >
                <span className="text-xl leading-none" aria-hidden>
                  {CATEGORY_EMOJI[id]}
                </span>
                <span className="[word-break:keep-all]">{breakableCategoryLabel(id)}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-col gap-5 rounded-card border border-line/70 bg-surface p-4 shadow-card">
          {partner ? (
            <Field label="支払う人（引き落とされる口座・カード）">
              <div className="flex gap-2">
                {members.map((member) => (
                  <button
                    key={member.userId}
                    type="button"
                    onClick={() => setPaidBy(member.userId)}
                    aria-pressed={paidBy === member.userId}
                    className={cn(
                      'flex min-h-[48px] min-w-0 flex-1 items-center justify-center gap-2 rounded-xl px-2 text-[15px]',
                      choiceClass(paidBy === member.userId),
                    )}
                  >
                    <MemberDot color={member.color} />
                    <span className="truncate">{member.label}</span>
                  </button>
                ))}
              </div>
            </Field>
          ) : null}

          <Field label="引き落とし">
            <div className="flex gap-2">
              {(['monthly', 'yearly'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setFrequency(value)}
                  aria-pressed={frequency === value}
                  className={cn(
                    'min-h-[48px] flex-1 rounded-xl px-2 text-[15px]',
                    choiceClass(frequency === value),
                  )}
                >
                  {RECURRING_FREQUENCY_LABEL[value]}
                </button>
              ))}
            </div>
          </Field>

          <div className="flex gap-3">
            {frequency === 'yearly' ? (
              <div className="flex-1">
                <Field label="月" htmlFor="month" required>
                  <Select
                    id="month"
                    name="month"
                    value={month}
                    onChange={(e) => setMonth(e.target.value)}
                  >
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                      <option key={m} value={m}>
                        {m}月
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            ) : (
              <input type="hidden" name="month" value="" />
            )}
            <div className="flex-1">
              <Field label="日" htmlFor="dayOfMonth" required>
                <Select
                  id="dayOfMonth"
                  name="dayOfMonth"
                  value={dayOfMonth}
                  onChange={(e) => setDayOfMonth(e.target.value)}
                >
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                      {d === 31 ? '月末（31日）' : `${d}日`}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </div>
        </div>

        {isEdit ? (
          <label className="flex min-h-[60px] cursor-pointer items-center gap-3 rounded-card border border-line/70 bg-surface px-4 py-3 shadow-card">
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold text-ink">自動で記録する</span>
              <span className="block text-xs text-ink-faint">オフにすると停止中になり、記録しなくなります</span>
            </span>
            <input
              type="checkbox"
              name="active"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="peer sr-only"
            />
            <span
              aria-hidden
              className="relative h-7 w-12 shrink-0 rounded-full bg-line transition-colors dark:bg-selected peer-checked:bg-accent dark:peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand after:absolute after:left-0.5 after:top-0.5 after:h-6 after:w-6 after:rounded-full after:bg-white after:shadow-card after:transition-transform peer-checked:after:translate-x-5 peer-checked:after:bg-on-accent"
            />
          </label>
        ) : (
          <label className="flex cursor-pointer items-start gap-3 rounded-card border border-line/70 bg-surface px-4 py-3.5 text-sm leading-relaxed text-ink-soft shadow-card">
            <input
              type="checkbox"
              name="postThisMonth"
              checked={postThisMonth}
              onChange={(e) => setPostThisMonth(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 accent-brand"
            />
            <span>
              今月の引き落とし日をもう過ぎている場合、今月分もすぐに記録する
              <span className="block text-xs text-ink-faint">
                今月分を自分で記録済みなら、チェックしないでください。
              </span>
            </span>
          </label>
        )}

        {/* 保存は画面の下に固定する。エラーもボタンのすぐ上に出して、見落とさないようにする */}
        <div className="sticky bottom-0 z-10 -mx-4 flex flex-col gap-2 border-t border-line/70 bg-canvas/90 px-4 pb-[calc(10px+env(safe-area-inset-bottom))] pt-2.5 backdrop-blur-xl backdrop-saturate-150">
          <FormError message={state.error} />
          <Button type="submit" size="lg" pending={pending}>
            {pending ? '保存中…' : isEdit ? '保存する' : '登録する'}
          </Button>
        </div>
      </form>

      {item ? <DeleteFixedCostForm familyId={familyId} recurringId={item.id} /> : null}
    </div>
  );
}

function DeleteFixedCostForm({ familyId, recurringId }: { familyId: string; recurringId: string }) {
  const [state, action, pending] = useActionState(deleteRecurringAction, emptyFormState);
  return (
    <form action={action} className="flex flex-col gap-2 border-t border-line pt-4">
      <input type="hidden" name="familyId" value={familyId} />
      <input type="hidden" name="recurringId" value={recurringId} />
      <FormError message={state.error} />
      <ConfirmButton
        variant="danger-ghost"
        tone="danger"
        pending={pending}
        title="この固定費を削除しますか？"
        description="これまでに記録した支出は残ります。"
        confirmLabel="削除する"
      >
        <TrashIcon size={18} />
        {pending ? '削除中…' : 'この固定費を削除'}
      </ConfirmButton>
    </form>
  );
}
