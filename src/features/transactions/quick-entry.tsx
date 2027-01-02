'use client';

import { useActionState, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { recordRecurringAction, updateTransactionAction } from '@/features/transactions/actions';
import { updatePersonalExpenseAction } from '@/features/personal/actions';
import { ReceiptUploader } from '@/features/transactions/receipt-uploader';
import { KEPT, SAVED, saveOrKeep } from '@/features/transactions/save-or-keep';
import { dropFromDevice, useOfflineEntries } from '@/features/offline/use-offline-store';
import { catchNetworkError } from '@/lib/client-action';
import { emptyFormState, type FormState } from '@/lib/form-state';
import type { OfflineEntry } from '@/lib/offline/outbox';
import {
  amountEntryFrom,
  EMPTY_AMOUNT,
  formatAmountExpression,
  pressAmountKey,
  totalOf,
  type AmountKey,
} from '@/lib/money/amount-entry';
import { computeShares, resolveCategoryRule } from '@/lib/money/shares';
import { addDaysToDayKey } from '@/lib/datetime';
import { formatYen } from '@/lib/format';
import { findMember, findPartner, type MemberView } from '@/lib/members';
import {
  CATEGORY_EMOJI,
  CATEGORY_LABEL,
  type BurdenMode,
  type CategoryId,
  type CategoryRules,
} from '@/lib/types';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FormError, TextInput, choiceClass } from '@/components/ui/field';
import {
  AlertIcon,
  BackspaceIcon,
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  LockIcon,
  PlusIcon,
  SwapIcon,
} from '@/components/ui/icons';
import { MemberDot, SplitDot } from '@/components/ui/member-dot';
import { Yen } from '@/components/ui/yen';
import { cn } from '@/lib/cn';
import { breakableCategoryLabel, pickableCategoryIds } from '@/lib/categories';

/**
 * 支出の記録画面 (新規・編集で共通)。
 *
 * 目標は「金額 → カテゴリ → 保存」の 3 タップ。
 *   - 払った人は自分、負担はカテゴリの担当ルール、日付は今日が初期値
 *   - 上から「金額 → カテゴリ → テンキー」の順に並べ、テンキーを親指の届く下側に置く
 *   - 「この記録で何が起きるか」(誰の負担か・立替になるか) と保存ボタンは画面の下に固定して、
 *     スクロールしなくても結果を確かめて保存できるようにする
 *     計算はサーバーと同じ computeShares を使うので、表示と保存結果がずれない
 *   - 金額はテンキーで入力する (スマホのキーボードを出さない。PC は数字キーでも入力できる)
 *
 * 新しく記録するときは上の「ふたり / 自分だけ」で、自分だけの記録 (相手には見えない) に切り替えられる。
 * 自分だけのときは払った人・担当の点・負担の変更・レシート・負担の見込みを出さない。
 * 切り替えても入力中の金額・カテゴリ・日付・メモはそのまま。
 *
 * 新しい記録は、圏外や通信の失敗で送れなくても入力を失わないよう、端末に預かる (save-or-keep.ts)。
 */

export type EntryScope = 'pair' | 'me';

export type QuickEntryInitial = {
  transactionId?: string;
  /** 自分だけの記録を編集するとき、その ID (このときは自分だけに固定する) */
  personalExpenseId?: string;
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

/** テンキーの並び (4 列)。右端の「1 文字消す」と「＋」は 2 段分の高さ、0 は 2 列分の幅にする */
const KEYS: readonly { key: AmountKey; className?: string }[] = [
  { key: '1' },
  { key: '2' },
  { key: '3' },
  { key: 'back', className: 'row-span-2' },
  { key: '4' },
  { key: '5' },
  { key: '6' },
  { key: '7' },
  { key: '8' },
  { key: '9' },
  { key: '+', className: 'row-span-2' },
  { key: '00' },
  { key: '0', className: 'col-span-2' },
];
const KEY_LABEL: Partial<Record<AmountKey, string>> = { back: '1文字消す', '+': '足す' };

const BURDEN_OPTIONS: { value: BurdenMode; label: string }[] = [
  { value: 'rule', label: '担当のルールどおり' },
  { value: 'payer', label: '払った人が持つ（おごり）' },
  { value: 'other', label: '払っていない方が持つ' },
  { value: 'split', label: '今回は折半' },
];

type QuickEntryProps = {
  familyId: string;
  /** 記録する人 (ログイン中の自分) */
  userId: string;
  members: MemberView[];
  rules: CategoryRules;
  /** ペアが記録画面に出すと決めたカテゴリ */
  visibleCategoryIds: CategoryId[];
  todayKey: string;
  initial: QuickEntryInitial;
  /** 固定費の「入力待ち」から開いたときの、固定費と「どの月の分か」 */
  recurring?: { id: string; month: string } | null;
  /** 新しく記録するときに最初に選んでおく側 (/add?scope=me なら自分だけ) */
  initialScope?: EntryScope;
  /** 圏外の画面 (/offline)。送らずに端末に預かる */
  offline?: boolean;
  /** 入力の途中かどうかが変わったとき (途中なら、圏外の画面から勝手に移動しない) */
  onEditingChange?: (editing: boolean) => void;
};

export function QuickEntry({
  retryId = null,
  ...props
}: QuickEntryProps & {
  /** 受け付けられなかった記録を入力し直すとき、端末に預かっているその記録の ID (/add?retry=) */
  retryId?: string | null;
}) {
  // round が変わるとフォームを作り直す。「続けて記録」では最初の状態に戻し、ID も新しくする
  const [form, setForm] = useState<{ round: number; from: OfflineEntry | null }>({
    round: 0,
    from: null,
  });
  const restartWith = (from: OfflineEntry | null) =>
    setForm((current) => ({ round: current.round + 1, from }));

  // 端末の中身はブラウザでしか読めないので、読めたときに 1 回だけ、内容を入れたフォームに替える
  const retrying = useOfflineEntries(retryId ? props.userId : null).find(({ id }) => id === retryId);
  if (retrying && form.round === 0) restartWith(retrying);

  const { from } = form;
  const refilled = from && {
    initialScope: from.scope,
    entryId: from.id,
    initial: {
      ...from,
      paidBy: props.members.some(({ userId }) => userId === from.paidBy) ? from.paidBy : props.userId,
      receiptStoragePath: null,
      receiptUrl: null,
    },
  };
  return (
    <QuickEntryForm
      key={form.round}
      {...props}
      {...refilled}
      onRestart={() => restartWith(null)}
      onRefill={restartWith}
    />
  );
}

function QuickEntryForm({
  familyId,
  userId,
  members,
  rules,
  visibleCategoryIds,
  todayKey,
  initial,
  recurring = null,
  initialScope = 'pair',
  offline = false,
  onEditingChange,
  entryId = null,
  onRestart,
  onRefill,
}: QuickEntryProps & {
  /** 入力し直す記録の ID。同じ ID で送るので、預かっている分と入れ替わる */
  entryId?: string | null;
  onRestart: () => void;
  onRefill: (entry: OfflineEntry) => void;
}) {
  const isPairEdit = Boolean(initial.transactionId);
  const isPersonalEdit = Boolean(initial.personalExpenseId);
  const isEdit = isPairEdit || isPersonalEdit;
  // 編集と固定費からの記録では、どちらの記録かは決まっているので切り替えを出さない
  const canSwitchScope = !isEdit && !recurring;
  const [scope, setScope] = useState<EntryScope>(
    isPersonalEdit ? 'me' : isPairEdit || recurring ? 'pair' : initialScope,
  );
  const isMe = scope === 'me';

  const [amountEntry, setAmountEntry] = useState(() => amountEntryFrom(initial.amount));
  const [categoryId, setCategoryId] = useState<CategoryId | null>(initial.categoryId);
  const [paidBy, setPaidBy] = useState(initial.paidBy);
  const [date, setDate] = useState(initial.date);
  const [memo, setMemo] = useState(initial.memo);
  const [burdenMode, setBurdenMode] = useState<BurdenMode>(initial.burdenMode);

  // 編集中の記録 (や固定費から開いた記録) のカテゴリが隠されていても、選んだ状態が見えるよう並べる。
  // 押すたびに並びが変わらないよう、最初のカテゴリだけで決める
  const categoryChoices = useMemo(
    () => pickableCategoryIds(visibleCategoryIds, initial.categoryId),
    [visibleCategoryIds, initial.categoryId],
  );

  const amount = totalOf(amountEntry);
  const expression = formatAmountExpression(amountEntry);
  const memberIds = useMemo(() => members.map((m) => m.userId), [members]);
  const partner = findPartner(members);
  const yesterdayKey = addDaysToDayKey(todayKey, -1);

  const busyRef = useRef(false);

  // PC では数字キー・「+」・バックスペースでも金額を入力できるようにする
  // (メモ欄などに入力中のときは横取りしない)
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (event.metaKey || event.ctrlKey || event.altKey || busyRef.current) return;
      if (/^[0-9+]$/.test(event.key)) {
        setAmountEntry((current) => pressAmountKey(current, event.key as AmountKey));
      } else if (event.key === 'Backspace') {
        setAmountEntry((current) => pressAmountKey(current, 'back'));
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

  // 端末で作る記録の ID。同じフォームから送り直す間は変えない (届いていた記録を 2 件にしないため)
  const entryIdRef = useRef<string | null>(entryId);

  /** 新しい記録の内容。編集と固定費の金額の入力は null (端末に預からず、Server Action で送る) */
  function entryToKeep(formData: FormData): OfflineEntry | null {
    if (isEdit || recurring || !categoryId) return null;
    entryIdRef.current ??= crypto.randomUUID();
    const receipt = formData.get('receiptStoragePath');
    return {
      id: entryIdRef.current,
      userId,
      familyId,
      scope,
      savedAt: new Date().toISOString(),
      amount,
      categoryId,
      paidBy: isMe ? userId : paidBy,
      date,
      memo: memo.trim(),
      burdenMode: isMe ? 'rule' : burdenMode,
      receiptStoragePath: !isMe && typeof receipt === 'string' && receipt ? receipt : null,
      maybeSent: false,
      error: null,
    };
  }

  const router = useRouter();
  const [state, action, pending] = useActionState(
    async (prev: FormState, formData: FormData): Promise<FormState> => {
      const entry = entryToKeep(formData);
      if (!entry) {
        const save = isPersonalEdit
          ? updatePersonalExpenseAction
          : isPairEdit
            ? updateTransactionAction
            : recordRecurringAction;
        return catchNetworkError(save)(prev, formData);
      }
      const result = await saveOrKeep(entry, offline);
      if (result.success === SAVED) {
        // 続けて記録しやすいよう、一覧に戻って「記録しました」を出す (id は「取り消す」に使う)
        router.push(isMe ? `/me?done=me-saved&id=${entry.id}` : `/home?done=saved&id=${entry.id}`);
        // 「戻る」で開く前の画面にも、いまの記録を入れる
        router.refresh();
      }
      return result;
    },
    emptyFormState,
  );
  // 保存できたあと、画面が移るまでの間も「保存中」のままにする
  const busy = pending || state.success === SAVED;
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  const editing =
    state.success !== KEPT &&
    (amountEntry.some((term) => term !== '') ||
      categoryId !== null ||
      memo !== '' ||
      date !== initial.date ||
      paidBy !== initial.paidBy ||
      burdenMode !== initial.burdenMode);
  useEffect(() => onEditingChange?.(editing), [editing, onEditingChange]);

  const canSubmit = amount > 0 && categoryId !== null && !busy;
  const submitLabel = busy ? '保存中' : isEdit ? '保存する' : '記録する';
  const customDate = date !== todayKey && date !== yesterdayKey;

  if (state.success === KEPT) {
    return (
      <KeptNotice
        entryId={state.data?.entryId ?? ''}
        userId={userId}
        offline={offline}
        summary={state.data?.summary ?? ''}
        onRestart={onRestart}
        onRefill={onRefill}
      />
    );
  }

  return (
    // 保存中 (最長 12 秒) に金額などを変えても反映されないので、触れないようにしておく
    <form action={action} inert={busy} className="flex flex-col gap-3">
      <input type="hidden" name="familyId" value={familyId} />
      {initial.transactionId ? (
        <input type="hidden" name="transactionId" value={initial.transactionId} />
      ) : null}
      {initial.personalExpenseId ? (
        <input type="hidden" name="expenseId" value={initial.personalExpenseId} />
      ) : null}
      {recurring ? (
        <>
          <input type="hidden" name="recurringId" value={recurring.id} />
          <input type="hidden" name="recurringMonth" value={recurring.month} />
        </>
      ) : null}
      <input type="hidden" name="amount" value={amount > 0 ? amount : ''} />
      <input type="hidden" name="categoryId" value={categoryId ?? ''} />
      <input type="hidden" name="paidBy" value={paidBy} />
      <input type="hidden" name="burdenMode" value={burdenMode} />

      <FormError message={state.error} />

      {/* 金額と払った人 */}
      <section
        aria-label="金額と払った人"
        className="rounded-[24px] border border-line/70 bg-surface px-3 py-3 shadow-card"
      >
        {canSwitchScope ? (
          <div
            role="radiogroup"
            aria-label="記録する先"
            className="mx-auto mb-1.5 flex w-fit gap-0.5 rounded-full bg-surface-muted p-0.5"
          >
            {(
              [
                { value: 'pair', label: 'ふたりの支出' },
                { value: 'me', label: '自分だけ' },
              ] as const
            ).map((option) => {
              const selected = scope === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  // 送信中に切り替えると、返ってきたエラーが別の側の表示に隠れてしまう
                  disabled={pending}
                  onClick={() => setScope(option.value)}
                  className={cn(
                    // 見た目は低く (1 画面に収めるため)、押せる範囲は上下に広げる
                    "relative flex min-h-[30px] items-center gap-1 rounded-full px-3.5 text-[13px] font-bold transition-all after:absolute after:inset-x-0 after:-inset-y-2 after:content-['']",
                    selected ? 'bg-selected text-ink shadow-card' : 'text-ink-faint hover:text-ink-soft',
                  )}
                >
                  {option.value === 'me' ? <LockIcon size={14} /> : null}
                  {option.label}
                </button>
              );
            })}
          </div>
        ) : null}
        <div
          className="relative flex min-h-[48px] flex-col items-center justify-center gap-1"
          aria-live="polite"
        >
          {/* 足し算の途中は、式の分だけ合計を小さくして高さを変えない */}
          {expression ? (
            <span className="tabular max-w-[70%] truncate text-[13px] font-semibold leading-none text-ink-soft">
              {expression}
            </span>
          ) : null}
          <Yen
            value={amount}
            className={cn(
              'font-extrabold leading-none tracking-tight transition-colors',
              expression ? 'text-[31px]' : 'text-[42px]',
              amount > 0 ? 'text-ink' : 'text-ink-faint',
            )}
          />
          {amount > 0 ? (
            <button
              type="button"
              onClick={() => setAmountEntry(EMPTY_AMOUNT)}
              aria-label="金額を消す"
              className="pressable absolute right-0 top-1/2 -mt-5 flex h-10 w-10 items-center justify-center rounded-full text-ink-faint hover:bg-surface-muted"
            >
              <CloseIcon size={18} />
            </button>
          ) : null}
        </div>
        {partner && !isMe ? (
          <div
            role="radiogroup"
            aria-label="払った人"
            className="mt-2 flex gap-1 rounded-2xl bg-surface-muted p-1"
          >
            {members.map((member) => {
              const selected = paidBy === member.userId;
              return (
                <button
                  key={member.userId}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setPaidBy(member.userId)}
                  className={cn(
                    'flex min-h-[44px] min-w-0 flex-1 items-center justify-center gap-2 rounded-xl px-2 text-sm font-bold transition-all',
                    selected ? 'bg-selected text-ink shadow-card' : 'text-ink-faint hover:text-ink-soft',
                  )}
                >
                  <MemberDot color={member.color} className={cn(!selected && 'opacity-50')} />
                  <span className="truncate">{member.label}が払った</span>
                </button>
              );
            })}
          </div>
        ) : null}
      </section>

      {/* カテゴリ (色の点 = 担当者、2 色 = 折半) */}
      <fieldset className="mt-1">
        <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
          <legend className="text-sm font-bold text-ink">カテゴリ</legend>
          {partner && !isMe ? (
            <span className="flex items-center gap-2.5 text-[11px] font-semibold text-ink-faint">
              {members.map((member) => (
                <span key={member.userId} className="flex items-center gap-1">
                  <MemberDot size="sm" color={member.color} />
                  {member.label}
                </span>
              ))}
              <span className="flex items-center gap-1">
                <SplitDot size="sm" />
                折半
              </span>
            </span>
          ) : null}
        </div>
        <div className="grid grid-cols-4 gap-2">
          {categoryChoices.map((id) => {
            const rule = resolveCategoryRule(id, rules, memberIds);
            const selected = id === categoryId;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setCategoryId(id)}
                aria-pressed={selected}
                className={cn(
                  'relative flex min-h-[56px] flex-col items-center justify-center gap-1 rounded-2xl px-1 py-1.5 text-[11px] leading-tight sm:text-xs',
                  choiceClass(selected),
                )}
              >
                <span className="text-xl leading-none" aria-hidden>
                  {CATEGORY_EMOJI[id]}
                </span>
                <span className="[word-break:keep-all]">{breakableCategoryLabel(id)}</span>
                {partner && !isMe ? (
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

      {/* テンキー */}
      <div className="grid grid-cols-4 gap-2" role="group" aria-label="金額の入力">
        {KEYS.map(({ key, className }) => (
          <button
            key={key}
            type="button"
            onClick={() => setAmountEntry((current) => pressAmountKey(current, key))}
            aria-label={KEY_LABEL[key] ?? key}
            className={cn(
              'pressable tabular flex min-h-[44px] items-center justify-center rounded-2xl text-[22px] font-semibold',
              KEY_LABEL[key]
                ? 'bg-surface-muted text-ink-soft active:bg-line'
                : 'border border-line/60 bg-surface text-ink shadow-card active:bg-surface-muted',
              className,
            )}
          >
            {key === 'back' ? (
              <BackspaceIcon size={24} />
            ) : key === '+' ? (
              <PlusIcon size={24} />
            ) : (
              key
            )}
          </button>
        ))}
      </div>

      {/* 日付とメモ */}
      <section
        aria-label="日付とメモ"
        className="flex flex-col gap-3 rounded-[20px] border border-line/70 bg-surface p-4 shadow-card"
      >
        <div className="flex items-center gap-3">
          <span className="w-12 shrink-0 text-sm font-semibold text-ink-soft">日付</span>
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {[
              { key: todayKey, label: '今日' },
              { key: yesterdayKey, label: '昨日' },
            ].map((option) => (
              <button
                key={option.label}
                type="button"
                onClick={() => setDate(option.key)}
                aria-pressed={date === option.key}
                className={cn('min-h-[42px] shrink-0 rounded-xl px-3.5 text-sm', choiceClass(date === option.key))}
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
              className={cn(
                'min-h-[42px] min-w-0 flex-1 rounded-xl px-2 text-sm',
                choiceClass(customDate),
              )}
            />
          </div>
        </div>

        <div className="flex items-center gap-3">
          <label htmlFor="memo" className="w-12 shrink-0 text-sm font-semibold text-ink-soft">
            メモ
          </label>
          <TextInput
            id="memo"
            name="memo"
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            maxLength={100}
            placeholder="店名など（任意）"
          />
        </div>
      </section>

      {/*
        負担の変更とレシート (ふだんは閉じておく)。自分だけの記録には無いので隠す。
        外さずに隠すのは、ふたりに戻したときに付けたレシートを残すため
      */}
      <details
        hidden={isMe}
        className="group rounded-[20px] border border-line/70 bg-surface shadow-card"
        open={initial.burdenMode !== 'rule' || Boolean(initial.receiptStoragePath)}
      >
        <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-2 rounded-[20px] px-4 text-sm font-semibold text-ink-soft">
          <span>
            {offline ? '負担を変える' : '負担を変える・レシートを付ける'}
            {burdenMode !== 'rule' ? (
              <span className="ml-2 rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-bold text-brand-dark">
                変更あり
              </span>
            ) : null}
          </span>
          <ChevronDownIcon size={18} className="details-chevron transition-transform" />
        </summary>
        <div className="flex flex-col gap-4 border-t border-line/70 p-4">
          {partner ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm font-semibold text-ink-soft">誰が負担する？</p>
              <div className="grid grid-cols-2 gap-2">
                {BURDEN_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setBurdenMode(option.value)}
                    aria-pressed={burdenMode === option.value}
                    className={cn(
                      'min-h-[48px] rounded-xl px-2 text-[13px] leading-snug',
                      choiceClass(burdenMode === option.value),
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {offline ? null : (
            <ReceiptUploader
              familyId={familyId}
              initialStoragePath={initial.receiptStoragePath}
              initialPreviewUrl={initial.receiptUrl}
            />
          )}
        </div>
      </details>

      {/*
        画面の下に固定: この記録で何が起きるか + 保存。
        1 行にまとめて高さを抑え、テンキーの最後の段まで 1 画面に収める。
      */}
      <div className="sticky bottom-0 z-10 -mx-4 mt-1 border-t border-line/70 bg-canvas/90 px-4 pb-[calc(10px+env(safe-area-inset-bottom))] pt-2.5 backdrop-blur-xl backdrop-saturate-150">
        <div className="flex items-center gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-2.5" aria-live="polite">
            {isMe ? (
              <>
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-muted text-ink-soft"
                  aria-hidden
                >
                  <LockIcon size={16} />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[11px] font-semibold text-ink-faint">
                    自分だけの記録・{partner ? `${partner.label}には見えません` : 'あなたにだけ見えます'}
                  </p>
                  <p className="line-clamp-2 text-[13px] font-bold leading-snug text-ink">
                    {amount <= 0
                      ? '金額を入力してください'
                      : !categoryId
                        ? 'カテゴリを選んでください'
                        : 'あなたにだけ見えます'}
                  </p>
                </div>
              </>
            ) : preview && !isMe ? (
              <>
                <span
                  className={cn(
                    'flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
                    preview.advance > 0 ? 'bg-warn-soft text-warn' : 'bg-accent-soft text-accent',
                  )}
                  aria-hidden
                >
                  {preview.advance > 0 ? (
                    <SwapIcon size={16} />
                  ) : (
                    <MemberDot color={findMember(members, paidBy).color} />
                  )}
                </span>
                <div className="min-w-0">
                  {preview.ruleText ? (
                    <p className="truncate text-[11px] font-semibold text-ink-faint">{preview.ruleText}</p>
                  ) : null}
                  <p className="line-clamp-2 text-[13px] font-bold leading-snug text-ink">
                    {preview.outcome}
                  </p>
                </div>
              </>
            ) : (
              <p className="text-[13px] font-semibold leading-snug text-ink-faint">
                {amount <= 0 ? '金額を入力してください' : 'カテゴリを選んでください'}
              </p>
            )}
          </div>
          <Button type="submit" size="cta" disabled={!canSubmit} pending={pending} className="shrink-0">
            {submitLabel}
          </Button>
        </div>
      </div>
    </form>
  );
}

/** 端末に預かったあとの表示。フォームと入れ替えて出す (圏外では別の画面に移れないため) */
function KeptNotice({
  entryId,
  userId,
  offline,
  summary,
  onRestart,
  onRefill,
}: {
  entryId: string;
  userId: string;
  offline: boolean;
  summary: string;
  onRestart: () => void;
  onRefill: (entry: OfflineEntry) => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  // フォームと入れ替わったことが読み上げで分かるよう、見出しに移る
  useEffect(() => headingRef.current?.focus(), []);

  const entry = useOfflineEntries(userId).find((candidate) => candidate.id === entryId);
  // 圏外の画面では送らないので、端末から無くなったのは下の一覧で捨てられたとき
  const discarded = offline && !entry;
  useEffect(() => {
    if (discarded) onRestart();
  }, [discarded, onRestart]);
  if (discarded) return null;

  const [title, detail] = !entry
    ? ['記録しました', '通信が戻ったので、預かっていた記録を送りました']
    : entry.error
      ? ['受け付けられませんでした', entry.error]
      : ['端末に預かりました', '次につながった状態でアプリを開くと、自動で送ります'];

  return (
    <Card className="flex flex-col items-center gap-1 px-5 py-8 text-center">
      <span
        className={cn(
          'mb-2 flex h-12 w-12 items-center justify-center rounded-2xl',
          entry?.error ? 'bg-danger-soft text-danger' : 'bg-accent-soft text-accent',
        )}
      >
        {entry?.error ? <AlertIcon size={26} /> : <CheckIcon size={26} />}
      </span>
      <h2
        ref={headingRef}
        tabIndex={-1}
        role="status"
        className="text-lg font-bold text-ink outline-none"
      >
        {title}
      </h2>
      <p className="text-[15px] font-semibold text-ink-soft">{summary}</p>
      <p className="mt-1 text-sm leading-relaxed text-ink-faint">{detail}</p>
      <div className="mt-5 flex w-full flex-col gap-2">
        {entry?.error ? (
          <Button type="button" size="lg" onClick={() => onRefill(entry)}>
            入力し直す
          </Button>
        ) : (
          <Button type="button" size="lg" onClick={onRestart}>
            続けて記録
          </Button>
        )}
        {offline ? null : (
          <ButtonLink href="/home" variant="secondary" size="lg">
            ホームへ
          </ButtonLink>
        )}
        {/* 一度送ろうとしたものは届いているかもしれないので、「取り消せた」と思わせない */}
        {entry && !entry.maybeSent ? (
          <Button
            type="button"
            variant="ghost"
            size="md"
            onClick={() => {
              dropFromDevice(entryId);
              onRestart();
            }}
          >
            取り消す
          </Button>
        ) : null}
      </div>
    </Card>
  );
}
