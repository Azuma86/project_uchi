'use client';

import { useState, useSyncExternalStore } from 'react';
import { CheckIcon } from '@/components/ui/icons';
import { Toast, ToastButton } from '@/components/ui/toast';
import { cn } from '@/lib/cn';
import { readTheme, saveTheme, subscribeTheme, type Theme } from '@/lib/theme';

const OPTIONS: { value: Theme; label: string; done: string }[] = [
  { value: 'light', label: 'ライト', done: '表示をライトにしました' },
  { value: 'dark', label: 'ブラック', done: '表示をブラックにしました' },
];

const NO_QUERY_KEYS: readonly string[] = [];
const UNDO_MS = 8000;

/** 表示テーマの選択。この端末だけの設定で、押したらすぐ変わる (保存ボタンは無い) */
export function ThemePicker() {
  // サーバーでは端末の設定が分からないので、読み込みが済むまではどれも選ばれていない状態で出す
  const theme = useSyncExternalStore<Theme | null>(subscribeTheme, readTheme, () => null);
  const [changed, setChanged] = useState<{
    message: string;
    previous: Theme;
    serial: number;
  } | null>(null);

  function choose(option: (typeof OPTIONS)[number]) {
    saveTheme(option.value);
    setChanged((current) => ({
      message: option.done,
      previous: theme ?? 'light',
      serial: (current?.serial ?? 0) + 1,
    }));
  }

  function undo() {
    if (changed) saveTheme(changed.previous);
    setChanged(null);
  }

  return (
    <>
      <fieldset>
        <legend className="sr-only">表示テーマ</legend>
        <div className="grid grid-cols-2 gap-2">
          {OPTIONS.map((option) => {
            const selected = option.value === theme;
            return (
              <label
                key={option.value}
                className={cn(
                  'pressable relative flex cursor-pointer flex-col items-center gap-2 rounded-2xl border p-2.5 pb-3 text-center text-xs font-semibold',
                  'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand',
                  selected
                    ? 'border-brand bg-brand-soft text-brand-dark shadow-[inset_0_0_0_1px_var(--color-brand)]'
                    : 'border-line bg-surface text-ink-soft hover:bg-surface-muted',
                )}
              >
                <input
                  type="radio"
                  name="theme"
                  value={option.value}
                  checked={selected}
                  onChange={() => choose(option)}
                  className="sr-only"
                />
                <Preview theme={option.value} />
                <span>{option.label}</span>
                <span
                  aria-hidden
                  className={cn(
                    'flex h-5 w-5 items-center justify-center rounded-full',
                    selected ? 'bg-brand text-on-brand' : 'border-2 border-ink-faint',
                  )}
                >
                  {selected ? <CheckIcon size={14} strokeWidth={3} /> : null}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <p className="mt-2.5 px-1 text-xs leading-relaxed text-ink-faint">
        この端末だけの設定です。相手の画面は変わりません。
      </p>
      {changed ? (
        <Toast
          key={changed.serial}
          message={changed.message}
          queryKeys={NO_QUERY_KEYS}
          durationMs={UNDO_MS}
        >
          <form action={undo}>
            <ToastButton pending={false}>元に戻す</ToastButton>
          </form>
        </Toast>
      ) : null}
    </>
  );
}

/** 見本の色。選ぶ前に両方を見せるので、いまのテーマで変わる色の変数は使わず globals.css の値を書く */
const PREVIEW_COLOR: Record<Theme, { canvas: string; card: string; line: string; text: string; brand: string }> = {
  light: { canvas: '#f6f5f1', card: '#ffffff', line: '#e7e4dc', text: '#1f2328', brand: '#0b72b5' },
  dark: { canvas: '#000000', card: '#22201d', line: '#4a463e', text: '#f3f1ec', brand: '#62b5ee' },
};

function Preview({ theme }: { theme: Theme }) {
  const color = PREVIEW_COLOR[theme];
  return (
    <span
      aria-hidden
      className="flex h-16 w-full flex-col gap-1.5 overflow-hidden rounded-xl border border-line p-2 dark:border-selected"
      style={{ backgroundColor: color.canvas }}
    >
      <span className="h-1 w-3/5 rounded-full" style={{ backgroundColor: color.text }} />
      <span
        className="flex-1 rounded-md border"
        style={{ backgroundColor: color.card, borderColor: color.line }}
      />
      <span className="h-2 rounded-full" style={{ backgroundColor: color.brand }} />
    </span>
  );
}
