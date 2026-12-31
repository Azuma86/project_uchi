'use client';

import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';
import {
  addCommentAction,
  deleteCommentAction,
  markCommentsReadAction,
} from '@/features/transactions/comment-actions';
import { catchNetworkError } from '@/lib/client-action';
import { COMMENT_PRESETS, MAX_COMMENT_LENGTH, MAX_COMMENTS } from '@/lib/comments';
import { formatJstDateTime } from '@/lib/datetime';
import { emptyFormState } from '@/lib/form-state';
import { findMember, type MemberView } from '@/lib/members';
import type { TransactionComment } from '@/lib/types';
import { Avatar } from '@/components/ui/avatar';
import { Button, Spinner } from '@/components/ui/button';
import { Card, SectionHeader } from '@/components/ui/card';
import { ConfirmButton } from '@/components/ui/confirm-button';
import { FormError, TextInput } from '@/components/ui/field';
import { cn } from '@/lib/cn';

const sendComment = catchNetworkError(addCommentAction);
const removeComment = catchNetworkError(deleteCommentAction);

/**
 * 記録へのひとこと。
 * 相手のひとことは左、自分のひとことは右に出す。よく使う言葉は 1 タップで送れる。
 */
export function Comments({
  familyId,
  transactionId,
  comments,
  members,
  selfId,
  unread,
}: {
  familyId: string;
  transactionId: string;
  comments: TransactionComment[];
  members: MemberView[];
  selfId: string;
  /** 相手のひとことをまだ読んでいないか (画面に入ったら読んだことにする) */
  unread: boolean;
}) {
  const [state, action, pending] = useActionState(sendComment, emptyFormState);
  const [deleteState, deleteAction] = useActionState(removeComment, emptyFormState);
  const isFull = comments.length >= MAX_COMMENTS;

  // 開いただけでは負担の内訳の下に隠れていることがあるので、いちばん新しいひとことが
  // 画面に入ってから読んだことにする
  const latestRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!unread || !latestRef.current) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      // 通信に失敗しても「届いています」が残るだけなので、何も出さない
      markCommentsReadAction({ familyId, transactionId }).catch(() => undefined);
    });
    observer.observe(latestRef.current);
    return () => observer.disconnect();
  }, [unread, familyId, transactionId]);

  const target = (
    <>
      <input type="hidden" name="familyId" value={familyId} />
      <input type="hidden" name="transactionId" value={transactionId} />
    </>
  );

  return (
    <section id="comments" className="scroll-mt-20">
      <SectionHeader title="ひとこと" />
      <Card className="flex flex-col gap-4 p-4">
        {comments.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {comments.map((comment, index) => {
              const author = findMember(members, comment.userId);
              const isMine = comment.userId === selfId;
              return (
                <li
                  key={comment.id}
                  ref={index === comments.length - 1 ? latestRef : undefined}
                  className={cn('flex items-start gap-2', isMine && 'flex-row-reverse')}
                >
                  <Avatar
                    displayName={author.displayName}
                    photoUrl={author.photoUrl}
                    color={author.color}
                    size="sm"
                  />
                  <div className={cn('flex min-w-0 max-w-[78%] flex-col', isMine && 'items-end')}>
                    <p className="whitespace-pre-wrap break-words rounded-2xl bg-surface-muted px-3.5 py-2 text-[15px] leading-snug text-ink">
                      <span className="sr-only">{author.label}: </span>
                      {comment.text}
                    </p>
                    <div className="mt-0.5 flex items-center gap-1 px-1 text-[11px] text-ink-faint">
                      <time dateTime={comment.createdAt}>{formatJstDateTime(comment.createdAt)}</time>
                      {isMine ? (
                        <form action={deleteAction}>
                          {target}
                          <input type="hidden" name="commentId" value={comment.id} />
                          <DeleteButton text={comment.text} />
                        </form>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}
        <FormError message={deleteState.error} />

        {isFull ? (
          <p className="text-center text-xs text-ink-faint">
            ひとことは1つの記録に{MAX_COMMENTS}個までです
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label="よく使うひとこと">
              {COMMENT_PRESETS.map((text) => (
                <form key={text} action={action}>
                  {target}
                  <input type="hidden" name="text" value={text} />
                  <PresetButton text={text} disabled={pending} />
                </form>
              ))}
            </div>
            <CommentForm action={action} disabled={pending} sent={state}>
              {target}
            </CommentForm>
            <FormError message={state.error} />
          </div>
        )}
      </Card>
    </section>
  );
}

// 押したボタンだけにくるくるを出すため、送信中かどうかは親の <form> から読む

function DeleteButton({ text }: { text: string }) {
  const { pending } = useFormStatus();
  return (
    <ConfirmButton
      variant="ghost"
      size="sm"
      tone="danger"
      pending={pending}
      title="このひとことを消しますか？"
      description={text}
      confirmLabel="消す"
    >
      消す
    </ConfirmButton>
  );
}

function PresetButton({ text, disabled }: { text: string; disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={disabled}
      aria-busy={pending || undefined}
      className="pressable flex min-h-[44px] items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-sm font-semibold text-ink-soft hover:bg-surface-muted disabled:opacity-60"
    >
      {pending ? <Spinner /> : null}
      {text}
    </button>
  );
}

/** 自由入力。送れたら空にし、送れなかったら書いた文を残す */
function CommentForm({
  action,
  disabled,
  sent,
  children,
}: {
  action: (formData: FormData) => void;
  disabled: boolean;
  sent: { success?: string | null };
  children: React.ReactNode;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  // 送ったときの結果を控える。結果が新しくなるまでが「この入力欄から送信中」
  const [sentBefore, setSentBefore] = useState<object | null>(null);
  const submitted = useRef(false);

  useEffect(() => {
    if (sent.success && submitted.current && inputRef.current) inputRef.current.value = '';
    submitted.current = false;
  }, [sent]);

  return (
    <form
      className="flex items-center gap-2"
      // <form action> は送信のたびに入力を空に戻すので、失敗したときに文が消えないよう自分で送る
      onSubmit={(event) => {
        event.preventDefault();
        submitted.current = true;
        setSentBefore(sent);
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
    >
      {children}
      <TextInput
        ref={inputRef}
        name="text"
        required
        maxLength={MAX_COMMENT_LENGTH}
        aria-label="ひとことを書く"
        placeholder="ひとことを書く"
        autoComplete="off"
        enterKeyHint="send"
      />
      <Button
        type="submit"
        variant="soft"
        size="md"
        disabled={disabled}
        pending={disabled && sentBefore === sent}
        className="shrink-0"
      >
        送る
      </Button>
    </form>
  );
}
