import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KEPT, SAVED, saveOrKeep } from '@/features/transactions/save-or-keep';
import type { OfflineEntry } from '@/lib/offline/outbox';

/** 新しい記録の保存。どの終わり方でも、入力した内容が「記録」か「端末」か「画面」のどれかに残ること */

let items: Map<string, string>;
let online: boolean;
let respond: () => Promise<Response>;
/** 送っている最中に端末にあった記録の数 */
let keptWhileSending: number;

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const kept = () => [...items.values()].map((value) => JSON.parse(value) as OfflineEntry);

beforeEach(() => {
  items = new Map();
  online = true;
  keptWhileSending = -1;
  vi.stubGlobal('navigator', {
    get onLine() {
      return online;
    },
  });
  vi.stubGlobal('window', {
    dispatchEvent: () => true,
    localStorage: {
      get length() {
        return items.size;
      },
      key: (index: number) => [...items.keys()][index] ?? null,
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
      removeItem: (key: string) => items.delete(key),
    },
  });
  vi.stubGlobal('fetch', async () => {
    keptWhileSending = items.size;
    return respond();
  });
  return () => vi.unstubAllGlobals();
});

const entry: OfflineEntry = {
  id: '7a4d3a52-7a4f-4f0e-9a55-0d7a4b1f3c11',
  userId: 'taro',
  familyId: 'pair',
  scope: 'pair',
  savedAt: '2026-12-31T01:00:00.000Z',
  amount: 1280,
  categoryId: 'food',
  paidBy: 'taro',
  date: '2026-12-31',
  memo: 'ライフ',
  burdenMode: 'rule',
  receiptStoragePath: null,
  maybeSent: false,
  error: null,
};

describe('新しい記録の保存', () => {
  it('送っている間も端末に置き、記録できたら片づける', async () => {
    respond = async () => reply({ status: 'saved', id: entry.id });
    expect(await saveOrKeep(entry, false)).toEqual({ success: SAVED });
    expect(keptWhileSending).toBe(1);
    expect(kept()).toEqual([]);
  });

  it('通信できない・サーバーの不調・JSON でない返事なら端末に預かる', async () => {
    const failures = [
      async () => Promise.reject(new TypeError('Failed to fetch')),
      async () => reply({ status: 'retry' }, 503),
      async () => new Response('<html>Bad Gateway</html>', { status: 502 }),
    ];
    for (const failure of failures) {
      items.clear();
      respond = failure;
      expect(await saveOrKeep(entry, false)).toMatchObject({
        success: KEPT,
        data: { entryId: entry.id, summary: expect.stringContaining('ライフ') },
      });
      // 届いているかもしれないので、「どこにも残らない」とは言わない印を付ける
      expect(kept()).toMatchObject([{ id: entry.id, maybeSent: true, error: null }]);
    }
  });

  it('圏外なら送らずに預かる', async () => {
    online = false;
    expect(await saveOrKeep(entry, false)).toMatchObject({ success: KEPT });
    online = true;
    items.clear();
    expect(await saveOrKeep(entry, true)).toMatchObject({ success: KEPT });
    expect(keptWhileSending).toBe(-1);
    expect(kept()).toMatchObject([{ maybeSent: false }]);
  });

  it('受け付けられなければ理由を返す。入力し直しの途中なら、端末の前の内容は残す', async () => {
    respond = async () => reply({ status: 'rejected', message: '払った人を選び直してください。' }, 400);
    expect(await saveOrKeep(entry, false)).toEqual({ error: '払った人を選び直してください。' });
    expect(kept()).toEqual([]);

    items.set(`uchi:outbox:${entry.id}`, JSON.stringify({ ...entry, amount: 500, error: '前の理由' }));
    await saveOrKeep(entry, false);
    expect(kept()).toMatchObject([{ amount: 500, error: '払った人を選び直してください。' }]);

    respond = async () => reply({ status: 'saved', id: entry.id });
    await saveOrKeep(entry, false);
    expect(kept()).toEqual([]);
  });

  it('端末にも書けないときは、入力を画面に残すためにエラーを返す', async () => {
    window.localStorage.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    respond = async () => reply({ status: 'retry' }, 503);
    const state = await saveOrKeep(entry, false);
    expect(state.success).toBeUndefined();
    expect(state.error).toContain('預かれませんでした');
  });
});
