'use client';

import { useActionState, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { undoCreatePersonalExpenseAction } from '@/features/personal/actions';
import { undoCreateTransactionAction } from '@/features/transactions/actions';
import { useSession } from '@/components/providers/session-provider';
import { catchNetworkError } from '@/lib/client-action';
import { emptyFormState, type FormState } from '@/lib/form-state';
import { Toast, ToastButton, ToastLink } from '@/components/ui/toast';

/**
 * 保存・削除のあとに出すお知らせ。
 *
 * Server Action は終わったら `?done=<種類>` を付けて画面を移る。それをここで拾って Toast を出す。
 * レイアウトに 1 つだけ置くので、どの画面に戻っても同じ見た目で「終わったこと」が分かる。
 * 新しく記録したときは `&id=<記録ID>` も付き、「取り消す」に使う。
 *
 * Toast は表示したら URL から `done` と `id` を消す。消えたあとも出し続けたいので、
 * 何を出しているかは URL ではなくこのコンポーネントの state で持つ。
 *
 * 別の画面に移ったら消す。残しておくと、次の記録のテンキーに「取り消す」が重なり、
 * 金額を打つつもりで直前の記録を取り消してしまう。
 */
type UndoAction = (prev: FormState, formData: FormData) => Promise<FormState>;
type FlashMessage = { message: string; undo?: UndoAction; next?: { href: string; label: string } };

const MESSAGES: Record<string, FlashMessage> = {
  saved: {
    message: '記録しました',
    undo: catchNetworkError(undoCreateTransactionAction),
    next: { href: '/add', label: '続けて記録' },
  },
  updated: { message: '保存しました' },
  deleted: { message: '記録を削除しました' },
  'fixed-saved': { message: '固定費を保存しました' },
  'fixed-deleted': { message: '固定費を削除しました' },
  'recurring-skipped': { message: 'この月の分は「なし」にしました' },
  'recurring-already': { message: 'この月の分はもう済んでいます' },
  'me-saved': {
    // 自分だけの記録の画面に移るので、「自分だけ」と書かなくても分かる
    message: '記録しました',
    undo: catchNetworkError(undoCreatePersonalExpenseAction),
    next: { href: '/add?scope=me', label: '続けて記録' },
  },
  'me-updated': { message: '保存しました' },
  'me-deleted': { message: '記録を削除しました' },
};

/** URL から消すクエリ */
const QUERY_KEYS = ['done', 'id'] as const;
const READ_MS = 4500;
/** 「取り消す」を見つけて押せるよう、長めに出す */
const UNDO_MS = 8000;

export function FlashToast() {
  const params = useSearchParams();
  const pathname = usePathname();
  const done = params.get('done');
  const [seen, setSeen] = useState<string | null>(null);
  const [flash, setFlash] = useState<{
    kind: string;
    id: string | null;
    pathname: string;
    serial: number;
  } | null>(null);

  // 新しい `done` が来たときだけ出し直す (描画中に前回の値と比べる React の定番の書き方)
  if (done !== seen) {
    setSeen(done);
    if (done && MESSAGES[done]) {
      setFlash({ kind: done, id: params.get('id'), pathname, serial: (flash?.serial ?? 0) + 1 });
    }
  }

  // 隠すだけだと、元の画面に戻ったときに同じお知らせがもう一度出る
  if (flash && flash.pathname !== pathname) setFlash(null);

  if (!flash) return null;
  const { message, undo, next } = MESSAGES[flash.kind]!;
  if (undo && flash.id) {
    return (
      <UndoableToast key={flash.serial} message={message} id={flash.id} undo={undo} next={next} />
    );
  }
  return (
    <Toast key={flash.serial} queryKeys={QUERY_KEYS} message={message} durationMs={READ_MS}>
      {next ? <ToastLink href={next.href}>{next.label}</ToastLink> : null}
    </Toast>
  );
}

/** 「取り消す」付きのお知らせ。押したら、同じ場所に結果を出す */
function UndoableToast({
  message,
  id,
  undo,
  next,
}: {
  message: string;
  id: string;
  undo: UndoAction;
  next?: { href: string; label: string };
}) {
  const { familyId } = useSession();
  const [state, action, pending] = useActionState(undo, emptyFormState);

  // 結果も同じ Toast に出す (作り直すと、読み上げの対象から外れて「取り消しました」が読まれない)
  const result = state.success ?? state.error;
  return (
    <Toast
      queryKeys={QUERY_KEYS}
      message={result ?? message}
      tone={state.error ? 'error' : 'success'}
      // 取り消している間は、結果が出るまで消さない
      durationMs={pending ? null : state.success ? READ_MS : UNDO_MS}
    >
      {/* 失敗したときは、もう一度押せるように残す */}
      {state.success ? null : (
        <>
          <form action={action}>
            <input type="hidden" name="familyId" value={familyId} />
            <input type="hidden" name="id" value={id} />
            <ToastButton pending={pending}>取り消す</ToastButton>
          </form>
          {next && !pending && !result ? <ToastLink href={next.href}>{next.label}</ToastLink> : null}
        </>
      )}
    </Toast>
  );
}
