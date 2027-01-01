import { describe, expect, it } from 'vitest';
import {
  listOfflineEntries,
  offlineEntriesFingerprint,
  patchOfflineEntry,
  putOfflineEntry,
  removeOfflineEntry,
  type OfflineEntry,
} from '@/lib/offline/outbox';
import {
  clearOfflineProfile,
  offlineProfileText,
  readOfflineProfile,
  saveOfflineProfile,
  type OfflineProfile,
} from '@/lib/offline/profile';

/** localStorage の代わり */
class MemoryStorage {
  private items = new Map<string, string>();
  full = false;
  get length() {
    return this.items.size;
  }
  key(index: number) {
    return [...this.items.keys()][index] ?? null;
  }
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    if (this.full) throw new DOMException('full', 'QuotaExceededError');
    this.items.set(key, value);
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
}

const entry = (overrides: Partial<OfflineEntry> = {}): OfflineEntry => ({
  id: 'e1',
  userId: 'taro',
  familyId: 'pair',
  scope: 'pair',
  savedAt: '2026-12-31T01:00:00.000Z',
  amount: 1280,
  categoryId: 'food',
  paidBy: 'taro',
  date: '2026-12-31',
  memo: '',
  burdenMode: 'rule',
  receiptStoragePath: null,
  maybeSent: false,
  error: null,
  ...overrides,
});

describe('端末に預かった記録', () => {
  it('預かった順に返し、消したものは返さない', () => {
    const store = new MemoryStorage();
    putOfflineEntry(store, entry({ id: 'b', savedAt: '2026-12-31T02:00:00.000Z' }));
    putOfflineEntry(store, entry({ id: 'a' }));
    expect(listOfflineEntries(store, 'taro').map((e) => e.id)).toEqual(['a', 'b']);
    removeOfflineEntry(store, 'a');
    expect(listOfflineEntries(store, 'taro').map((e) => e.id)).toEqual(['b']);
  });

  it('別の人がログインしていても、その人の記録としては出さない', () => {
    const store = new MemoryStorage();
    putOfflineEntry(store, entry());
    expect(listOfflineEntries(store, 'hanako')).toEqual([]);
    // 消えてはいない
    expect(listOfflineEntries(store, 'taro')).toHaveLength(1);
  });

  it('壊れたデータや知らないカテゴリは飛ばし、ほかの記録は返す', () => {
    const store = new MemoryStorage();
    store.setItem('uchi:outbox:x', '{');
    store.setItem('uchi:outbox:y', 'null');
    store.setItem('uchi:outbox:z', JSON.stringify({ ...entry({ id: 'z' }), categoryId: 'nope' }));
    store.setItem('uchi:outbox:w', JSON.stringify({ ...entry({ id: 'w' }), amount: '100' }));
    store.setItem('other-key', JSON.stringify(entry({ id: 'other' })));
    putOfflineEntry(store, entry());
    expect(listOfflineEntries(store, 'taro').map((e) => e.id)).toEqual(['e1']);
  });

  it('状態を書き換える。もう無いものは作り直さない', () => {
    const store = new MemoryStorage();
    putOfflineEntry(store, entry());
    const before = offlineEntriesFingerprint(store);
    expect(patchOfflineEntry(store, 'e1', { error: '送れない理由' })).toMatchObject({
      amount: 1280,
      error: '送れない理由',
    });
    expect(offlineEntriesFingerprint(store)).not.toBe(before);

    removeOfflineEntry(store, 'e1');
    expect(patchOfflineEntry(store, 'e1', { error: null })).toBeNull();
    expect(listOfflineEntries(store, 'taro')).toEqual([]);
  });

  it('端末に書けなかったことを知らせる', () => {
    const store = new MemoryStorage();
    store.full = true;
    expect(putOfflineEntry(store, entry())).toBe(false);
  });
});

describe('ペアの控え', () => {
  const profile = {
    userId: 'taro',
    familyId: 'pair',
    members: [{ userId: 'taro', label: 'あなた', photoUrl: 'https://example.com/me.png' }],
    rules: {},
    visibleCategoryIds: ['food'],
  } as unknown as OfflineProfile;

  it('写真の URL を除いて置き、消せる', () => {
    const store = new MemoryStorage();
    saveOfflineProfile(store, profile);
    expect(offlineProfileText(store)).not.toContain('example.com');
    expect(readOfflineProfile(offlineProfileText(store))).toMatchObject({
      userId: 'taro',
      members: [{ label: 'あなた', photoUrl: null }],
    });
    clearOfflineProfile(store);
    expect(readOfflineProfile(offlineProfileText(store))).toBeNull();
  });

  it('壊れた控えと、形の違う古い控えは無いものとして扱う', () => {
    expect(readOfflineProfile('{')).toBeNull();
    expect(readOfflineProfile('null')).toBeNull();
    expect(readOfflineProfile(JSON.stringify({ version: 0, profile }))).toBeNull();
    expect(readOfflineProfile(JSON.stringify({ version: 1, profile: { userId: 'a' } }))).toBeNull();
  });
});
