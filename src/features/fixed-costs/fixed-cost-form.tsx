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
  CATEGORY_IDS,
  CATEGORY_LABEL,
  RECURRING_FREQUENCY_LABEL,
  type CategoryId,
  type RecurringFrequency,
  type RecurringItem,
} from '@/lib/types';
import { Button, ButtonLink } from '@/components/ui/button';
import { Field, FormError, Select, TextInput } from '@/components/ui/field';
import { MemberDot } from '@/components/ui/member-dot';
import { cn } from '@/lib/cn';

/**
 * 固定費の登録・編集フォーム。
 * 金額を空欄にすると「毎回入力する」固定費になり、引き落とし日にホームで入力を促す。
 */
export function FixedCostForm({
  familyId,
  members,
  selfId,
  defaultMonth,
  item,
}: {
  familyId: string;
  members: MemberView[];
  selfId: string;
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
  const [categoryId, setCategoryId] = useState<CategoryId>(item?.categoryId ?? 'rent');
  const [paidBy, setPaidBy] = useState(item?.paidBy ?? selfId);
  const [frequency, setFrequency] = useState<RecurringFrequency>(item?.frequency ?? 'monthly');
  const [dayOfMonth, setDayOfMonth] = useState(String(item?.dayOfMonth ?? 27));
  const [month, setMonth] = useState(String(item?.month ?? defaultMonth));
  const [active, setActive] = useState(item?.active ?? true);
  const [postThisMonth, setPostThisMonth] = useState(false);
  const partner = findPartner(members);

  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="familyId" value={familyId} />
        {item ? <input type="hidden" name="recurringId" value={item.id} /> : null}
        <input type="hidden" name="paidBy" value={paidBy} />
        <input type="hidden" name="frequency" value={frequency} />

        <FormError message={state.error} />

        <Field label="名前" htmlFor="name" required>
          <TextInput
            id="name"
            name="name"
            required
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例: 家賃、電気代、Netflix"
          />
        </Field>

        <Field
          label="金額"
          htmlFor="amount"
          hint="電気代など毎月金額が変わるものは空欄にしてください。引き落とし日に入力をお願いします。"
        >
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg text-ink-soft">
              ¥
            </span>
            <TextInput
              id="amount"
              name="amount"
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="空欄 = 毎回入力する"
              className="tabular pl-7 text-lg font-semibold"
            />
          </div>
        </Field>

        <Field label="カテゴリ" htmlFor="categoryId" required>
          <Select
            id="categoryId"
            name="categoryId"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value as CategoryId)}
          >
            {CATEGORY_IDS.map((id) => (
              <option key={id} value={id}>
                {CATEGORY_EMOJI[id]} {CATEGORY_LABEL[id]}
              </option>
            ))}
          </Select>
        </Field>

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
                    'flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl border px-2 text-[15px] font-medium transition-colors',
                    paidBy === member.userId
                      ? 'border-brand bg-brand-soft text-brand-dark'
                      : 'border-line text-ink-soft hover:bg-surface-muted',
                  )}
                >
                  <MemberDot color={member.color} />
                  {member.label}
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
                  'min-h-[46px] flex-1 rounded-xl border px-2 text-[15px] font-medium transition-colors',
                  frequency === value
                    ? 'border-brand bg-brand-soft text-brand-dark'
                    : 'border-line text-ink-soft hover:bg-surface-muted',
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

        {isEdit ? (
          <label className="flex min-h-[46px] items-center gap-3 rounded-xl border border-line bg-surface px-3 text-[15px] text-ink">
            <input
              type="checkbox"
              name="active"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="h-5 w-5 accent-brand"
            />
            有効（オフにすると自動で記録しなくなります）
          </label>
        ) : (
          <label className="flex items-start gap-3 rounded-xl border border-line bg-surface px-3 py-3 text-sm leading-relaxed text-ink-soft">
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

        <div className="flex flex-col gap-2 pt-2">
          <Button type="submit" size="lg" disabled={pending}>
            {pending ? '保存中…' : isEdit ? '保存する' : '登録する'}
          </Button>
          <ButtonLink href="/fixed-costs" variant="ghost" size="lg">
            キャンセル
          </ButtonLink>
        </div>
      </form>

      {item ? <DeleteFixedCostForm familyId={familyId} recurringId={item.id} /> : null}
    </div>
  );
}

function DeleteFixedCostForm({ familyId, recurringId }: { familyId: string; recurringId: string }) {
  const [state, action, pending] = useActionState(deleteRecurringAction, emptyFormState);
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (!window.confirm('この固定費を削除しますか?\nこれまでに記録した支出は残ります。')) {
          event.preventDefault();
        }
      }}
      className="flex flex-col gap-2 border-t border-line pt-4"
    >
      <input type="hidden" name="familyId" value={familyId} />
      <input type="hidden" name="recurringId" value={recurringId} />
      <FormError message={state.error} />
      <Button type="submit" variant="danger" size="lg" disabled={pending}>
        {pending ? '削除中…' : 'この固定費を削除する'}
      </Button>
    </form>
  );
}
