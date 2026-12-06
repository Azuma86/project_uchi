'use client';

import { useActionState, useEffect, useMemo, useState } from 'react';
import { createTransactionAction, updateTransactionAction } from '@/features/transactions/actions';
import { ReceiptUploader } from '@/features/transactions/receipt-uploader';
import { emptyFormState } from '@/lib/form-state';
import { computeShares, resolveCategoryRule } from '@/lib/money/shares';
import { addDaysToDayKey } from '@/lib/datetime';
import { formatYen } from '@/lib/format';
import { findMember, findPartner, type MemberView } from '@/lib/members';
import {
  CATEGORY_EMOJI,
  CATEGORY_IDS,
  CATEGORY_LABEL,
  type BurdenMode,
  type CategoryId,
  type CategoryRules,
} from '@/lib/types';
import { Button, ButtonLink } from '@/components/ui/button';
import { FormError, TextInput } from '@/components/ui/field';
import { MemberDot, SplitDot } from '@/components/ui/member-dot';
import { cn } from '@/lib/cn';

/**
 * 支出の記録画面 (新規・編集で共通)。
 *
 * 目標は「金額 → カテゴリ → 保存」の 3 タップ。
 *   - 払った人は自分、負担はカテゴリの担当ルール、日付は今日が初期値
 *   - 保存する前に「この記録で何が起きるか」(誰の負担か・立替になるか) を 1 行で見せる
 *     計算はサーバーと同じ computeShares を使うので、表示と保存結果がずれない
 *   - 金額はテンキーで入力する (スマホのキーボードを出さない。PC は数字キーでも入力できる)
 */

export type QuickEntryInitial = {
  transactionId?: string;
  amount: number | null;
  categoryId: CategoryId | null;
  paidBy: string;
  /** JST の日付キー */
  date: string;
  memo: string;
  burdenMode: BurdenMode;
  receiptStoragePath: string | null;
  receiptUrl: string | null;
};

const MAX_DIGITS = 8;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'back'] as const;

const BURDEN_OPTIONS: { value: BurdenMode; label: string }[] = [
  { value: 'rule', label: '担当のルールどおり' },
  { value: 'payer', label: '払った人が持つ（おごり）' },
  { value: 'other', label: '払っていない方が持つ' },
  { value: 'split', label: '今回は折半' },
];

function appendDigits(current: string, key: string): string {
  if (key === 'back') return current.slice(0, -1);
  const next = (current + key).replace(/^0+/, '');
  return next.length > MAX_DIGITS ? current : next;
}

export function QuickEntry({
  familyId,
  members,
  rules,
  todayKey,
  initial,
  recurringId = null,
  cancelHref,
}: {
  familyId: string;
  members: MemberView[];
  rules: CategoryRules;
  todayKey: string;
  initial: QuickEntryInitial;
  recurringId?: string | null;
  cancelHref: string;
}) {
  const isEdit = Boolean(initial.transactionId);
  const [state, action, pending] = useActionState(
    isEdit ? updateTransactionAction : createTransactionAction,
    emptyFormState,
  );

  const [digits, setDigits] = useState(initial.amount ? String(initial.amount) : '');
  const [categoryId, setCategoryId] = useState<CategoryId | null>(initial.categoryId);
  const [paidBy, setPaidBy] = useState(initial.paidBy);
  const [date, setDate] = useState(initial.date);
  const [memo, setMemo] = useState(initial.memo);
  const [burdenMode, setBurdenMode] = useState<BurdenMode>(initial.burdenMode);

  const amount = digits ? Number(digits) : 0;
  const memberIds = useMemo(() => members.map((m) => m.userId), [members]);
  const partner = findPartner(members);
  const yesterdayKey = addDaysToDayKey(todayKey, -1);

  // PC では数字キーとバックスペースでも金額を入力できるようにする
  // (メモ欄などに入力中のときは横取りしない)
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (/^[0-9]$/.test(event.key)) {
        setDigits((current) => appendDigits(current, event.key));
      } else if (event.key === 'Backspace') {
        setDigits((current) => appendDigits(current, 'back'));
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const preview = useMemo(() => {
    if (!categoryId || amount <= 0) return null;
    const payer = findMember(members, paidBy);
    const rule = resolveCategoryRule(categoryId, rules, memberIds);
    const ruleText =
      burdenMode !== 'rule'
        ? `今回は「${BURDEN_OPTIONS.find((o) => o.value === burdenMode)?.label}」`
        : rule.type === 'split'
          ? `${CATEGORY_LABEL[categoryId]}は折半`
          : `${CATEGORY_LABEL[categoryId]}は${findMember(members, rule.userId).label}の担当`;

    if (!partner) {
      return { ruleText: null, outcome: `${payer.label}の負担として記録します`, advance: 0 };
    }

    const { shares, advance } = computeShares({
      amount,
      paidBy,
      categoryId,
      burdenMode,
      rules,
      memberIds,
    });
    const other = findMember(
      members,
      memberIds.find((id) => id !== paidBy) ?? partner.userId,
    );

    let outcome: string;
    if (advance === 0) outcome = `${payer.label}の負担になります（立替なし）`;
    else if (advance === amount) outcome = `${other.label}の分を${payer.label}が立て替えます`;
    else
      outcome = `${payer.label} ${formatYen(shares[paidBy] ?? 0)}／${other.label} ${formatYen(
        advance,
      )} の負担です`;
    return { ruleText, outcome, advance };
  }, [amount, burdenMode, categoryId, memberIds, members, paidBy, partner, rules]);

  const canSubmit = amount > 0 && categoryId !== null && !pending;
  const submitLabel = pending
    ? '保存中…'
    : amount <= 0
      ? '金額を入力してください'
      : !categoryId
        ? 'カテゴリを選んでください'
        : isEdit
          ? '保存する'
          : '記録する';

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="familyId" value={familyId} />
      {initial.transactionId ? (
        <input type="hidden" name="transactionId" value={initial.transactionId} />
      ) : null}
      {recurringId ? <input type="hidden" name="recurringId" value={recurringId} /> : null}
      <input type="hidden" name="amount" value={digits} />
      <input type="hidden" name="categoryId" value={categoryId ?? ''} />
      <input type="hidden" name="paidBy" value={paidBy} />
      <input type="hidden" name="burdenMode" value={burdenMode} />

      <FormError message={state.error} />

      {/* 金額 */}
      <div
        className="rounded-2xl border border-line bg-surface px-4 py-5 text-center"
        aria-live="polite"
      >
        <p className="text-xs text-ink-faint">金額</p>
        <p
          className={cn(
            'tabular mt-1 text-4xl font-bold tracking-tight',
            amount > 0 ? 'text-ink' : 'text-ink-faint/60',
          )}
        >
          {formatYen(amount)}
        </p>
      </div>

      {/* カテゴリ (色の点 = 担当者、2 色 = 折半) */}
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-ink-soft">カテゴリ</legend>
        <div className="grid grid-cols-4 gap-2">
          {CATEGORY_IDS.map((id) => {
            const rule = resolveCategoryRule(id, rules, memberIds);
            const selected = id === categoryId;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setCategoryId(id)}
                aria-pressed={selected}
                className={cn(
                  'relative flex min-h-[68px] flex-col items-center justify-center gap-1 rounded-xl border px-1 py-2 text-xs font-medium transition-colors',
                  selected
                    ? 'border-brand bg-brand-soft text-brand-dark'
                    : 'border-line bg-surface text-ink-soft hover:bg-surface-muted',
                )}
              >
                <span className="text-xl leading-none" aria-hidden>
                  {CATEGORY_EMOJI[id]}
                </span>
                <span className="leading-tight">{CATEGORY_LABEL[id]}</span>
                {partner ? (
                  <span className="absolute right-1.5 top-1.5">
                    {rule.type === 'split' ? (
                      <SplitDot size="sm" />
                    ) : (
                      <MemberDot size="sm" color={findMember(members, rule.userId).color} />
                    )}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* 払った人と日付 */}
      <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4">
        {partner ? (
          <div className="flex items-center gap-3">
            <span className="w-16 shrink-0 text-sm text-ink-soft">払った人</span>
            <div className="flex flex-1 gap-2">
              {members.map((member) => (
                <button
                  key={member.userId}
                  type="button"
                  onClick={() => setPaidBy(member.userId)}
                  aria-pressed={paidBy === member.userId}
                  className={cn(
                    'flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl border px-2 text-sm font-medium transition-colors',
                    paidBy === member.userId
                      ? 'border-brand bg-brand-soft text-brand-dark'
                      : 'border-line text-ink-soft hover:bg-surface-muted',
                  )}
                >
                  <MemberDot color={member.color} />
                  <span className="truncate">{member.label}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="flex items-center gap-3">
          <span className="w-16 shrink-0 text-sm text-ink-soft">日付</span>
          <div className="flex flex-1 flex-wrap items-center gap-2">
            {[
              { key: todayKey, label: '今日' },
              { key: yesterdayKey, label: '昨日' },
            ].map((option) => (
              <button
                key={option.label}
                type="button"
                onClick={() => setDate(option.key)}
                aria-pressed={date === option.key}
                className={cn(
                  'min-h-[38px] rounded-lg border px-3 text-sm font-medium transition-colors',
                  date === option.key
                    ? 'border-brand bg-brand-soft text-brand-dark'
                    : 'border-line text-ink-soft hover:bg-surface-muted',
                )}
              >
                {option.label}
              </button>
            ))}
            <input
              type="date"
              name="date"
              value={date}
              max={addDaysToDayKey(todayKey, 366)}
              onChange={(e) => e.target.value && setDate(e.target.value)}
              aria-label="日付を選ぶ"
              className="min-h-[38px] flex-1 rounded-lg border border-line bg-surface px-2 text-sm text-ink"
            />
          </div>
        </div>

        <div className="flex items-center gap-3">
          <label htmlFor="memo" className="w-16 shrink-0 text-sm text-ink-soft">
            メモ
          </label>
          <TextInput
            id="memo"
            name="memo"
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            maxLength={100}
            placeholder="店名など（任意）"
            className="min-h-[42px]"
          />
        </div>
      </div>

      {/* 負担の変更とレシート (ふだんは閉じておく) */}
      <details
        className="rounded-2xl border border-line bg-surface"
        open={initial.burdenMode !== 'rule' || Boolean(initial.receiptStoragePath)}
      >
        <summary className="flex min-h-[48px] cursor-pointer list-none items-center justify-between px-4 text-sm font-medium text-ink-soft">
          負担を変える・レシートを付ける
          <span aria-hidden>▾</span>
        </summary>
        <div className="flex flex-col gap-4 border-t border-line p-4">
          {partner ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-ink-soft">誰が負担する？</p>
              <div className="grid grid-cols-2 gap-2">
                {BURDEN_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setBurdenMode(option.value)}
                    aria-pressed={burdenMode === option.value}
                    className={cn(
                      'min-h-[44px] rounded-xl border px-2 text-sm font-medium transition-colors',
                      burdenMode === option.value
                        ? 'border-brand bg-brand-soft text-brand-dark'
                        : 'border-line text-ink-soft hover:bg-surface-muted',
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          <ReceiptUploader
            familyId={familyId}
            initialStoragePath={initial.receiptStoragePath}
            initialPreviewUrl={initial.receiptUrl}
          />
        </div>
      </details>

      {/* この記録で何が起きるか */}
      <div
        className={cn(
          'rounded-2xl border px-4 py-3 text-sm',
          preview && preview.advance > 0
            ? 'border-warn/30 bg-warn-soft text-warn'
            : 'border-line bg-surface-muted text-ink-soft',
        )}
        aria-live="polite"
      >
        {preview ? (
          <>
            {preview.ruleText ? <p className="text-xs opacity-80">{preview.ruleText}</p> : null}
            <p className="font-medium">→ {preview.outcome}</p>
            {preview.advance > 0 ? (
              <p className="mt-0.5 text-xs">精算に {formatYen(preview.advance)} 加わります</p>
            ) : null}
          </>
        ) : (
          <p>金額とカテゴリを選ぶと、誰の負担になるかがここに表示されます。</p>
        )}
      </div>

      {/* テンキー */}
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="金額の入力">
        {KEYS.map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setDigits((current) => appendDigits(current, key))}
            aria-label={key === 'back' ? '1文字消す' : key}
            className="tabular flex min-h-[54px] items-center justify-center rounded-xl border border-line bg-surface text-xl font-semibold text-ink transition-colors hover:bg-surface-muted active:bg-surface-muted"
          >
            {key === 'back' ? '⌫' : key}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-2 pb-2">
        <Button type="submit" size="lg" disabled={!canSubmit}>
          {submitLabel}
        </Button>
        <ButtonLink href={cancelHref} variant="ghost" size="lg">
          キャンセル
        </ButtonLink>
      </div>
    </form>
  );
}
