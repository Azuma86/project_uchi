import {
  dropFromDevice,
  keepOnDevice,
  offlineEntryOf,
  setSending,
} from '@/features/offline/use-offline-store';
import type { FormState } from '@/lib/form-state';
import { formatYen } from '@/lib/format';
import type { OfflineEntry } from '@/lib/offline/outbox';
import { sendEntry } from '@/lib/offline/send-entry';
import { CATEGORY_LABEL } from '@/lib/types';

/** 新しい記録を保存した結果。FormState の success に入れる */
export const SAVED = 'saved';
export const KEPT = 'kept';

/**
 * 新しい記録を保存する。送れなければ、入力を失わないように端末に預かる。
 *
 * 返事を待つ間 (最長 12 秒) にアプリが閉じられても失わないよう、送る前から端末に置いておき、
 * 結果が出たら片づける。
 * 端末で作った ID を付けて送るので、実は届いていた場合でも、
 * あとで送り直して 2 件になることはない。
 *
 * @param offline 圏外の画面から。送らずに預かる
 */
export async function saveOrKeep(entry: OfflineEntry, offline: boolean): Promise<FormState> {
  if (offline || !navigator.onLine) return keep(entry);

  // 受け付けられなかった記録を入力し直しているなら、前の内容。また断られたときに戻す
  const before = offlineEntryOf(entry.id);
  const attempt = { ...entry, maybeSent: true };
  setSending(entry.id, true);
  try {
    keepOnDevice(attempt);
    const result = await sendEntry(attempt);
    if (result.status === 'retry') return keep(attempt);

    if (result.status === 'rejected' && before) {
      keepOnDevice({ ...before, error: result.message });
    } else {
      dropFromDevice(entry.id);
    }
    return result.status === 'saved' ? { success: SAVED } : { error: result.message };
  } finally {
    setSending(entry.id, false);
  }
}

function keep(entry: OfflineEntry): FormState {
  if (!keepOnDevice(entry)) {
    return {
      error: '通信できず、端末にも預かれませんでした。電波のよいところで、もう一度保存してください。',
    };
  }
  const name = entry.memo || CATEGORY_LABEL[entry.categoryId];
  return {
    success: KEPT,
    data: { entryId: entry.id, summary: `${name} ${formatYen(entry.amount)}` },
  };
}
