'use client';

import { startTransition, useActionState, useEffect, useRef } from 'react';
import {
  addCommentAction,
  deleteCommentAction,
  markCommentsReadAction,
} from '@/features/transactions/comment-actions';
import { COMMENT_PRESETS, MAX_COMMENT_LENGTH, MAX_COMMENTS } from '@/lib/comments';
import { formatJstDateTime } from '@/lib/datetime';
import { emptyFormState } from '@/lib/form-state';
import { findMember, type MemberView } from '@/lib/members';
import type { TransactionComment } from '@/lib/types';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, SectionHeader } from '@/components/ui/card';
import { ConfirmButton } from '@/components/ui/confirm-button';
import { FormError, TextInput } from '@/components/ui/field';
import { cn } from '@/lib/cn';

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
  /** 相手のひとことをまだ読んでいないか (表示したら読んだことにする) */
  unread: boolean;
}) {
  const [state, action, pending] = useActionState(addCommentAction, emptyFormState);
  const [deleteState, deleteAction, deleting] = useActionState(deleteCommentAction, emptyFormState);
  const isFull = comments.length >= MAX_COMMENTS;

  useEffect(() => {
    if (unread) void markCommentsReadAction({ familyId, transactionId });
  }, [unread, familyId, transactionId]);

  const target = (
    <>
      <input type="hidden" name="familyId" value={familyId} />
      <input type="hidden" name="transactionId" value={transactionId} />
    </>
  );

  return (
    <section>
      <SectionHeader title="ひとこと" />
      <Card className="flex flex-col gap-4 p-4">
        {comments.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {comments.map((comment) => {
              const author = findMember(members, comment.userId);
              const isMine = comment.userId === selfId;
              return (
                <li
                  key={comment.id}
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
                          <ConfirmButton
                            variant="ghost"
                            size="sm"
                            tone="danger"
                            pending={deleting}
                            title="このひとことを消しますか？"
                            description={comment.text}
                            confirmLabel="消す"
                          >
                            消す
                          </ConfirmButton>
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
                  <button
                    type="submit"
                    disabled={pending}
                    className="pressable min-h-[44px] rounded-full border border-line bg-surface px-3 text-sm font-semibold text-ink-soft hover:bg-surface-muted disabled:opacity-60"
                  >
                    {text}
                  </button>
                </form>
              ))}
            </div>
            <CommentForm action={action} pending={pending} sent={state}>
              {target}
            </CommentForm>
            <FormError message={state.error} />
          </div>
        )}
      </Card>
    </section>
  );
}

/** 自由入力。送れたら空にし、送れなかったら書いた文を残す */
function CommentForm({
  action,
  pending,
  sent,
  children,
}: {
  action: (formData: FormData) => void;
  pending: boolean;
  sent: { success?: string | null };
  children: React.ReactNode;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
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
      <Button type="submit" variant="soft" size="md" pending={pending} className="shrink-0">
        送る
      </Button>
    </form>
  );
}
