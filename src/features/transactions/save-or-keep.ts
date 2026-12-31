import { keepOnDevice } from '@/features/offline/use-offline-store';
import type { FormState } from '@/lib/form-state';
import type { OfflineEntry } from '@/lib/offline/outbox';
import { sendEntry } from '@/lib/offline/send-entry';

/** 新しい記録を保存した結果。FormState の success に入れる */
export const SAVED = 'saved';
export const KEPT = 'kept';

/**
 * 新しい記録を保存する。送れなければ、入力を失わないように端末に預かる。
 *
 * 端末で作った ID を付けて送るので、実は届いていた場合でも、
 * あとで送り直して 2 件になることはない。
 *
 * @param offline 圏外の画面から。送らずに預かる
 */
export async function saveOrKeep(entry: OfflineEntry, offline: boolean): Promise<FormState> {
  const online = !offline && navigator.onLine;
  if (online) {
    const result = await sendEntry(entry);
    if (result.status === 'saved') return { success: SAVED, data: { entryId: result.id } };
    if (result.status === 'rejected') return { error: result.message };
  }
  return keepOnDevice({ ...entry, maybeSent: online })
    ? { success: KEPT, data: { entryId: entry.id } }
    : { error: '通信できず、端末にも預かれませんでした。電波のよいところで、もう一度保存してください。' };
}
