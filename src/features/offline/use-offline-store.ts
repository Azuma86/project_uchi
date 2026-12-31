'use client';

import { useMemo, useSyncExternalStore } from 'react';
import {
  listOfflineEntries,
  offlineEntriesFingerprint,
  patchOfflineEntry,
  putOfflineEntry,
  removeOfflineEntry,
  type OfflineEntry,
} from '@/lib/offline/outbox';
import {
  offlineProfileText,
  readOfflineProfile,
  type OfflineProfile,
} from '@/lib/offline/profile';

/**
 * localStorage に置いた送信待ちの記録と控えを、画面から使うための窓口。
 * 'storage' イベントは他のタブの変更しか知らせないので、同じタブの変更は自前のイベントで知らせる。
 */
const CHANGED = 'uchi:offline-changed';

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener('storage', onChange);
  };
}

export function keepOnDevice(entry: OfflineEntry): boolean {
  const kept = putOfflineEntry(window.localStorage, entry);
  window.dispatchEvent(new Event(CHANGED));
  return kept;
}

/** 預かっている記録の状態を書き換える。もう無ければ null */
export function updateOnDevice(
  id: string,
  patch: Partial<Pick<OfflineEntry, 'maybeSent' | 'error'>>,
): OfflineEntry | null {
  const entry = patchOfflineEntry(window.localStorage, id, patch);
  window.dispatchEvent(new Event(CHANGED));
  return entry;
}

export function dropFromDevice(id: string): void {
  removeOfflineEntry(window.localStorage, id);
  window.dispatchEvent(new Event(CHANGED));
}

/** その人の送信待ちの記録。サーバーで描く間と最初の表示では空 */
export function useOfflineEntries(userId: string | null): OfflineEntry[] {
  const fingerprint = useSyncExternalStore(
    subscribe,
    () => offlineEntriesFingerprint(window.localStorage),
    () => '',
  );
  return useMemo(
    () => (fingerprint && userId ? listOfflineEntries(window.localStorage, userId) : []),
    [fingerprint, userId],
  );
}

/** ペアの控え。undefined = まだ読んでいない (サーバーで描いた直後)、null = 控えがない */
export function useOfflineProfile(): OfflineProfile | null | undefined {
  const text = useSyncExternalStore(
    subscribe,
    () => offlineProfileText(window.localStorage),
    () => undefined,
  );
  return useMemo(() => (text === undefined ? undefined : readOfflineProfile(text)), [text]);
}
