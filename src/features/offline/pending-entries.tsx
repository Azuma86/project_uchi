'use client';

import {
  dropFromDevice,
  useFirstTryDone,
  useOfflineEntries,
} from '@/features/offline/use-offline-store';
import { formatJstDateWithWeekday } from '@/lib/datetime';
import { formatYen } from '@/lib/format';
import { findMember, type MemberView } from '@/lib/members';
import { CATEGORY_LABEL } from '@/lib/types';
import { ButtonLink } from '@/components/ui/button';
import { Card, SectionHeader } from '@/components/ui/card';
import { CategoryIcon } from '@/components/ui/category-icon';
import { ConfirmButton } from '@/components/ui/confirm-button';
import { Yen } from '@/components/ui/yen';

/** 端末に預かっている、まだ送っていない記録の一覧 (ホームと圏外の画面)。無ければ何も出さない */
export function PendingEntries({
  userId,
  members,
  offline = false,
}: {
  userId: string;
  members: MemberView[];
  /** 圏外の画面。ホームでは、開いてすぐの送信で送れなかったものだけを出す */
  offline?: boolean;
}) {
  const entries = useOfflineEntries(userId);
  const firstTryDone = useFirstTryDone();
  if (entries.length === 0 || (!offline && !firstTryDone)) return null;

  return (
    <section>
      <SectionHeader title="まだ送っていない記録" meta={`${entries.length}件`} />
      <Card className="overflow-hidden">
        <ul className="divide-y divide-line/70">
          {entries.map((entry) => {
            const name = entry.memo || CATEGORY_LABEL[entry.categoryId];
            return (
              <li key={entry.id} className="flex flex-col gap-2 px-4 py-3">
                <div className="flex items-center gap-3">
                  <CategoryIcon categoryId={entry.categoryId} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-semibold text-ink">
                      {name}
                    </p>
                    <p className="mt-0.5 text-xs leading-snug text-ink-faint">
                      {formatJstDateWithWeekday(`${entry.date}T00:00:00+09:00`)}
                      <span className="block">
                        {entry.scope === 'me'
                          ? '自分だけ'
                          : `${findMember(members, entry.paidBy).label}が払った`}
                      </span>
                    </p>
                  </div>
                  <Yen value={entry.amount} className="shrink-0 text-base font-bold text-ink" />
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      dropFromDevice(entry.id);
                    }}
                  >
                    <ConfirmButton
                      variant="ghost"
                      size="sm"
                      tone="danger"
                      title={`「${name}」${formatYen(entry.amount)}を捨てますか？`}
                      description={
                        entry.maybeSent && !entry.error
                          ? '送っている途中で通信が切れたので、もう届いているかもしれません。捨てたあと、つながったら履歴も確かめてください。'
                          : 'まだ送っていないので、捨てるとどこにも残りません。'
                      }
                      confirmLabel="捨てる"
                    >
                      捨てる
                    </ConfirmButton>
                  </form>
                </div>
                {entry.error ? (
                  <div className="flex items-center gap-2 rounded-xl bg-danger-soft py-1.5 pl-3 pr-1.5 text-xs leading-relaxed text-danger">
                    <p className="flex-1 py-1">受け付けられませんでした: {entry.error}</p>
                    {offline ? null : (
                      <ButtonLink href={`/add?retry=${entry.id}`} variant="ghost" size="sm">
                        入力し直す
                      </ButtonLink>
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </Card>
      {entries.some((entry) => entry.error === null) ? (
        <p className="mt-2 px-1 text-xs leading-relaxed text-ink-faint">
          つながった状態でアプリを開くと、自動で送ります
        </p>
      ) : null}
    </section>
  );
}
