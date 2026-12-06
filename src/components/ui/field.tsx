import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';
import { AlertIcon, CheckIcon } from '@/components/ui/icons';

// 文字の大きさは含めない (TextInput の inputSize で決める。className で上書きすると順序次第で負けるため)
const CONTROL =
  'w-full min-h-[48px] rounded-xl border border-line bg-surface px-3.5 py-2 text-ink ' +
  'transition-[border-color,box-shadow] placeholder:text-ink-faint ' +
  'focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15 ' +
  'disabled:bg-surface-muted disabled:text-ink-faint';

export function Field({
  label,
  htmlFor,
  hint,
  error,
  required,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-semibold text-ink-soft">
        {label}
        {required ? (
          <span className="ml-1 text-danger" aria-hidden>
            *
          </span>
        ) : null}
      </label>
      {children}
      {hint && !error ? <p className="text-xs leading-relaxed text-ink-faint">{hint}</p> : null}
      {error ? (
        <p className="text-xs text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** 16px 未満にすると iOS が入力時に画面を拡大するので、通常は 16px。lg は金額やコードの入力に使う */
const INPUT_SIZE = {
  md: 'text-[16px]',
  lg: 'text-xl font-bold',
};

export function TextInput({
  className,
  inputSize = 'md',
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { inputSize?: keyof typeof INPUT_SIZE }) {
  return <input className={cn(CONTROL, INPUT_SIZE[inputSize], className)} {...props} />;
}

export function TextArea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(CONTROL, 'min-h-[92px] resize-y text-[16px]', className)} {...props} />;
}

/**
 * セレクトボックス。
 *
 * OS 既定の矢印は見た目がバラバラなので appearance-none で消し、
 * 自前の ∨ アイコンを背景に描いている
 * (画像ファイルを増やさないよう SVG を data URI で埋め込む)。
 */
const SELECT_CHEVRON =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='%234f5661' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m5 7.5 5 5 5-5'/%3E%3C/svg%3E\")";

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(CONTROL, 'appearance-none bg-no-repeat pr-10 text-[16px]', className)}
      style={{
        backgroundImage: SELECT_CHEVRON,
        backgroundPosition: 'right 12px center',
        backgroundSize: '18px 18px',
      }}
      {...props}
    >
      {children}
    </select>
  );
}

export function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="animate-in flex items-start gap-2 rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm leading-relaxed text-danger"
    >
      <AlertIcon size={18} className="mt-px" />
      <span>{message}</span>
    </p>
  );
}

export function FormSuccess({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <p
      role="status"
      className="animate-in flex items-start gap-2 rounded-xl bg-accent-soft px-3.5 py-2.5 text-sm leading-relaxed text-accent"
    >
      <CheckIcon size={18} className="mt-px" />
      <span>{message}</span>
    </p>
  );
}

/**
 * 「押して選ぶ」ボタン (払った人・日付・負担の変え方など) の見た目。
 * 選ばれているものは青い枠と淡い青の背景にする。
 */
export function choiceClass(selected: boolean): string {
  return cn(
    'pressable border font-semibold',
    selected
      ? 'border-brand bg-brand-soft text-brand-dark shadow-[inset_0_0_0_1px_var(--color-brand)]'
      : 'border-line bg-surface text-ink-soft hover:bg-surface-muted',
  );
}

/** タブのように切り替える部品 (ログイン方法・はじめ方など) */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className="flex rounded-2xl bg-surface-muted p-1 text-sm" role="tablist" aria-label={label}>
      {options.map(([optionValue, optionLabel]) => (
        <button
          key={optionValue}
          type="button"
          role="tab"
          aria-selected={value === optionValue}
          onClick={() => onChange(optionValue)}
          className={cn(
            'min-h-[42px] flex-1 whitespace-nowrap rounded-xl px-1 text-[13px] font-semibold transition-all sm:text-sm',
            value === optionValue ? 'bg-surface text-ink shadow-card' : 'text-ink-soft hover:text-ink',
          )}
        >
          {optionLabel}
        </button>
      ))}
    </div>
  );
}
