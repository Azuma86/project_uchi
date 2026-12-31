import { isCategoryId } from '@/lib/categories';
import { BURDEN_MODES, type BurdenMode, type CategoryId } from '@/lib/types';

/**
 * 端末に預かっている、まだ送っていない記録 (送信待ち)。
 *
 * 圏外で記録したときや、送っている途中で通信が切れたときに localStorage へ置き、
 * つながったら送る (src/features/offline/offline-sync.tsx)。
 *
 * - 1 件 1 キーで持つ。まとめて 1 つの配列にすると、2 つのタブが同時に書いたときに片方が消える
 * - id は端末で作る UUID で、そのまま Firestore のドキュメント ID になる。
 *   「届いたのに返事だけ届かなかった」記録をもう一度送っても、2 件にならない
 * - 誰の記録かを必ず付ける。同じ端末で別の人がログインしても、その人の記録としては送らない
 */
export type OfflineEntry = {
  id: string;
  userId: string;
  familyId: string;
  /** 'pair' = ふたりの支出、'me' = 自分だけの記録 */
  scope: 'pair' | 'me';
  /** 端末に預かった時刻 (並び順に使う) */
  savedAt: string;
  amount: number;
  categoryId: CategoryId;
  paidBy: string;
  /** JST の日付キー */
  date: string;
  memo: string;
  burdenMode: BurdenMode;
  /** つながっている間に送り終えていたレシート */
  receiptStoragePath: string | null;
  /** 一度は送ろうとしたか。返事を受け取れなかっただけで、届いているかもしれない */
  maybeSent: boolean;
  /** サーバーが受け付けなかった理由。あるものは自動では送り直さない */
  error: string | null;
};

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

const PREFIX = 'uchi:outbox:';

function parseEntry(raw: string | null): OfflineEntry | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<OfflineEntry> | null;
    const isText = (v: unknown): v is string => typeof v === 'string';
    if (
      !value ||
      ![value.id, value.userId, value.familyId, value.savedAt, value.paidBy, value.date, value.memo].every(isText) ||
      (value.scope !== 'pair' && value.scope !== 'me') ||
      !Number.isInteger(value.amount) ||
      !isCategoryId(value.categoryId) ||
      !BURDEN_MODES.some((mode) => mode === value.burdenMode)
    ) {
      return null;
    }
    return {
      ...(value as OfflineEntry),
      receiptStoragePath: value.receiptStoragePath ?? null,
      maybeSent: value.maybeSent === true,
      error: value.error ?? null,
    };
  } catch {
    return null;
  }
}

/** その人の送信待ちの記録 (預かった順)。壊れたデータと他の人の分は返さない。 */
export function listOfflineEntries(store: Store, userId: string): OfflineEntry[] {
  const entries: OfflineEntry[] = [];
  for (let i = 0; i < store.length; i += 1) {
    const key = store.key(i);
    if (!key?.startsWith(PREFIX)) continue;
    const entry = parseEntry(store.getItem(key));
    if (entry?.userId === userId) entries.push(entry);
  }
  return entries.sort((a, b) => a.savedAt.localeCompare(b.savedAt) || a.id.localeCompare(b.id));
}

export function getOfflineEntry(store: Store, id: string): OfflineEntry | null {
  return parseEntry(store.getItem(PREFIX + id));
}

/** @returns 預かれたか。容量不足やプライベートブラウズで書けないことがある */
export function putOfflineEntry(store: Store, entry: OfflineEntry): boolean {
  try {
    store.setItem(PREFIX + entry.id, JSON.stringify(entry));
    return true;
  } catch {
    return false;
  }
}

/**
 * 預かっている記録の一部を書き換える。
 * @returns 書き換えたあとの記録。もう無ければ (送り終えた・捨てられた) null で、作り直さない
 */
export function patchOfflineEntry(
  store: Store,
  id: string,
  patch: Partial<Pick<OfflineEntry, 'maybeSent' | 'error'>>,
): OfflineEntry | null {
  const current = getOfflineEntry(store, id);
  if (!current) return null;
  const next = { ...current, ...patch };
  putOfflineEntry(store, next);
  return next;
}

export function removeOfflineEntry(store: Store, id: string): void {
  store.removeItem(PREFIX + id);
}

/** 変化を見つけるための、送信待ち全体の中身をつないだ文字列 */
export function offlineEntriesFingerprint(store: Store): string {
  const parts: string[] = [];
  for (let i = 0; i < store.length; i += 1) {
    const key = store.key(i);
    if (key?.startsWith(PREFIX)) parts.push(`${key}=${store.getItem(key)}`);
  }
  return parts.sort().join('\n');
}
