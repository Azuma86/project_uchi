'use client';

import { useMemo, useSyncExternalStore } from 'react';
import {
  getOfflineEntry,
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

/**
 * 記録画面が送っている最中の記録。
 * 途中でアプリが閉じられても失わないよう、送る前から端末に置くが、結果が出るまでは
 * 「送信待ち」として見せず、offline-sync.tsx にも送らせない。
 * メモリに持つので、閉じられたら印は消え、次に開いたときに送信待ちとして送られる。
 */
const sending = new Set<string>();

export function setSending(id: string, isSending: boolean): void {
  if (isSending) sending.add(id);
  else sending.delete(id);
  window.dispatchEvent(new Event(CHANGED));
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

/** 端末に預かっている記録。無ければ null */
export function offlineEntryOf(id: string): OfflineEntry | null {
  return getOfflineEntry(window.localStorage, id);
}

export function dropFromDevice(id: string): void {
  removeOfflineEntry(window.localStorage, id);
  window.dispatchEvent(new Event(CHANGED));
}

/** その人の送信待ちの記録。サーバーで描く間と最初の表示では空 */
export function useOfflineEntries(userId: string | null): OfflineEntry[] {
  const fingerprint = useSyncExternalStore(
    subscribe,
    () => `${offlineEntriesFingerprint(window.localStorage)}${[...sending].join()}`,
    () => '',
  );
  return useMemo(
    () =>
      fingerprint && userId
        ? listOfflineEntries(window.localStorage, userId).filter(({ id }) => !sending.has(id))
        : [],
    [fingerprint, userId],
  );
}

let firstTryDone = false;

/** 画面を開いて最初の送信を試し終えた (offline-sync.tsx) */
export function markFirstTryDone(): void {
  if (firstTryDone) return;
  firstTryDone = true;
  window.dispatchEvent(new Event(CHANGED));
}

/** すぐに送り終える記録を一瞬だけ出して、下のボタンの位置をずらさないために使う */
export function useFirstTryDone(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => firstTryDone,
    () => false,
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
