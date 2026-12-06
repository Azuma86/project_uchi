'use client';

import { useId, useRef, type ReactNode } from 'react';
import { Button, type ButtonVariant } from '@/components/ui/button';

/**
 * 押すと確認のシートを出し、「はい」で親の <form> を送信するボタン。
 *
 * ブラウザの window.confirm は見た目が OS 任せで、文言も読みにくいので、
 * <dialog> で自前の確認を出す。<dialog> はフォーカスの閉じ込めや Esc で閉じる動きを
 * ブラウザが面倒を見てくれるので、アクセシビリティの実装を増やさずに済む。
 *
 * 確認ボタンは type="submit" で、<dialog> は <form> の中にあるので、そのまま親のフォームが送られる。
 * 最初のフォーカスは「やめる」に置く (誤操作で消してしまわないように)。
 * autoFocus はサーバーで描いた HTML にしか効かず、showModal() は最初の「はい」にフォーカスするので、
 * 開いた直後に自分で「やめる」へフォーカスを移す。
 */
export function ConfirmButton({
  children,
  title,
  description,
  confirmLabel,
  tone = 'primary',
  variant = 'secondary',
  size = 'lg',
  pending = false,
  className,
}: {
  children: ReactNode;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  /** 確認ボタンの色。取り消せない操作は danger */
  tone?: 'primary' | 'danger';
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'lg' | 'cta';
  pending?: boolean;
  className?: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  return (
    <>
      <Button
        type="button"
        variant={variant}
        size={size}
        pending={pending}
        className={className}
        onClick={() => {
          dialogRef.current?.showModal();
          cancelRef.current?.focus();
        }}
      >
        {children}
      </Button>
      <dialog
        ref={dialogRef}
        className="sheet"
        aria-labelledby={titleId}
        // シートの外 (背景) を押したら閉じる
        onClick={(event) => {
          if (event.target === dialogRef.current) dialogRef.current?.close();
        }}
      >
        <div className="flex flex-col gap-2 px-6 pb-6 pt-5">
          <span aria-hidden className="mx-auto mb-2 h-1 w-10 rounded-full bg-line sm:hidden" />
          <h2 id={titleId} className="text-lg font-bold text-ink">
            {title}
          </h2>
          {description ? (
            <div className="whitespace-pre-line text-[15px] leading-relaxed text-ink-soft">
              {description}
            </div>
          ) : null}
          <div className="mt-4 flex flex-col gap-2 sm:flex-row-reverse">
            <Button
              type="submit"
              variant={tone === 'danger' ? 'danger-solid' : 'primary'}
              size="lg"
              className="sm:w-auto sm:flex-1"
              onClick={() => dialogRef.current?.close()}
            >
              {confirmLabel}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="lg"
              className="sm:w-auto sm:flex-1"
              ref={cancelRef}
              onClick={() => dialogRef.current?.close()}
            >
              やめる
            </Button>
          </div>
        </div>
      </dialog>
    </>
  );
}
