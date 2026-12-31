'use client';

import { dropFromDevice, updateOnDevice, useOfflineEntries } from '@/features/offline/use-offline-store';
import { formatJstDateWithWeekday } from '@/lib/datetime';
import { CATEGORY_LABEL } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, SectionHeader } from '@/components/ui/card';
import { CategoryIcon } from '@/components/ui/category-icon';
import { ConfirmButton } from '@/components/ui/confirm-button';
import { Yen } from '@/components/ui/yen';

/** 端末に預かっている、まだ送っていない記録の一覧 (ホームと圏外の画面)。無ければ何も出さない */
export function PendingEntries({ userId }: { userId: string }) {
  const entries = useOfflineEntries(userId);
  if (entries.length === 0) return null;

  return (
    <section>
      <SectionHeader title="まだ送っていない記録" meta={`${entries.length}件`} />
      <Card className="overflow-hidden">
        <ul className="divide-y divide-line/70">
          {entries.map((entry) => (
            <li key={entry.id} className="flex flex-col gap-2 px-4 py-3">
              <div className="flex items-center gap-3">
                <CategoryIcon categoryId={entry.categoryId} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold text-ink">
                    {entry.memo || CATEGORY_LABEL[entry.categoryId]}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-ink-faint">
                    {formatJstDateWithWeekday(`${entry.date}T00:00:00+09:00`)} ・{' '}
                    {entry.scope === 'me' ? '自分だけ' : 'ふたりの支出'}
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
                    title="この記録を捨てますか？"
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
                  <p className="flex-1">送れませんでした: {entry.error}</p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => updateOnDevice(entry.id, { error: null })}
                  >
                    もう一度送る
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </Card>
      <p className="mt-2 px-1 text-xs leading-relaxed text-ink-faint">
        つながった状態でアプリを開くと、自動で送ります
      </p>
    </section>
  );
}
