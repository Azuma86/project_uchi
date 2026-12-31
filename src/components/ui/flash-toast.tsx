'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Toast } from '@/components/ui/toast';

/**
 * 保存・削除のあとに出すお知らせ。
 *
 * Server Action は終わったら `?done=<種類>` を付けて画面を移る。それをここで拾って Toast を出す。
 * レイアウトに 1 つだけ置くので、どの画面に戻っても同じ見た目で「終わったこと」が分かる。
 *
 * Toast は表示したら URL から `done` を消す。消えたあとも出し続けたいので、
 * 何を出しているかは URL ではなくこのコンポーネントの state で持つ。
 */
const MESSAGES: Record<string, { message: string; actionHref?: string; actionLabel?: string }> = {
  saved: { message: '記録しました', actionHref: '/add', actionLabel: '続けて記録' },
  updated: { message: '保存しました' },
  deleted: { message: '記録を削除しました' },
  'fixed-saved': { message: '固定費を保存しました' },
  'fixed-deleted': { message: '固定費を削除しました' },
  'recurring-skipped': { message: 'この月の分は「なし」にしました' },
  'recurring-already': { message: 'この月の分はもう記録されています' },
  'me-saved': {
    message: '記録しました（自分だけ）',
    actionHref: '/add?scope=me',
    actionLabel: '続けて記録',
  },
  'me-updated': { message: '保存しました' },
  'me-deleted': { message: '記録を削除しました' },
};

export function FlashToast() {
  const done = useSearchParams().get('done');
  const [seen, setSeen] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ kind: string; serial: number } | null>(null);

  // 新しい `done` が来たときだけ出し直す (描画中に前回の値と比べる React の定番の書き方)
  if (done !== seen) {
    setSeen(done);
    if (done && MESSAGES[done]) setFlash({ kind: done, serial: (flash?.serial ?? 0) + 1 });
  }

  if (!flash) return null;
  const content = MESSAGES[flash.kind]!;
  return (
    <Toast
      key={flash.serial}
      queryKey="done"
      message={content.message}
      actionHref={content.actionHref}
      actionLabel={content.actionLabel}
    />
  );
}
