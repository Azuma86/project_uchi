'use client';

import { useEffect } from 'react';
import { AlertIcon } from '@/components/ui/icons';

/**
 * 予期しないエラーの表示。
 * エラーの内容はユーザーに見せず (内部構造が漏れるため)、
 * 詳細はサーバー側の Cloud Logging に記録されている。
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // digest はサーバーのログと突き合わせるための ID
    console.error('unexpected error', error.digest);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-3 px-6 text-center">
      <span
        aria-hidden
        className="mb-2 flex h-16 w-16 items-center justify-center rounded-3xl bg-warn-soft text-warn"
      >
        <AlertIcon size={30} />
      </span>
      <h1 className="text-xl font-extrabold text-ink">問題が発生しました</h1>
      <p className="text-sm leading-relaxed text-ink-soft">
        時間をおいて再度お試しください。
        {error.digest ? (
          <span className="mt-1 block text-xs text-ink-faint">エラーID: {error.digest}</span>
        ) : null}
      </p>
      <button
        type="button"
        onClick={reset}
        className="pressable mt-3 inline-flex min-h-[48px] items-center rounded-2xl bg-brand px-6 font-semibold text-on-brand shadow-brand"
      >
        再試行する
      </button>
    </main>
  );
}
