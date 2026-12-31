import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * public/sw.js の「圏外の画面の控え」の入れ替え。
 * 新しい HTML と古い JS が混ざると圏外の画面が動かなくなり、しかも圏外にならないと気づけない。
 */
const ORIGIN = 'https://app.test';
const url = (key: string | { url: string }) =>
  new URL(typeof key === 'string' ? key : key.url, ORIGIN).href;

class FakeCache {
  items = new Map<string, Response>();
  async match(key: string | { url: string }) {
    return this.items.get(url(key))?.clone();
  }
  async put(key: string | { url: string }, response: Response) {
    this.items.set(url(key), response);
  }
  async delete(key: { url: string }) {
    return this.items.delete(url(key));
  }
  async keys() {
    return [...this.items.keys()].map((href) => ({ url: href }));
  }
  async addAll() {}
}

let caches: Map<string, FakeCache>;
let files: Record<string, string>;
let online: boolean;
let handlers: Record<string, (event: unknown) => void>;

const html = (...assets: string[]) =>
  assets.map((name) => `<script src="/_next/static/chunks/${name}"></script>`).join('') +
  // Next.js は HTML の中のデータにも、引用符をエスケープした形で URL を書く
  `<script>self.__next_f.push([1,"\\"/_next/static/chunks/${assets[0]}\\""])</script>`;

beforeEach(() => {
  caches = new Map();
  online = true;
  handlers = {};
  files = { '/offline': html('a1.js'), '/_next/static/chunks/a1.js': 'a1', '/home': 'home' };
  const open = async (name: string) => {
    if (!caches.has(name)) caches.set(name, new FakeCache());
    return caches.get(name)!;
  };
  runInNewContext(readFileSync('public/sw.js', 'utf8'), {
    URL,
    Set,
    Promise,
    Error,
    // 偽のタイマーに差し替えられるよう、呼ぶときに探す
    setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
    clearTimeout: (timer: NodeJS.Timeout) => clearTimeout(timer),
    Response: Object.assign(function () {}, {
      redirect: (to: string, status: number) => ({ redirectedTo: to, status }),
      error: () => ({ type: 'error' }),
    }),
    fetch: async (input: string | { url: string }) => {
      if (!online) throw new TypeError('offline');
      const path = new URL(url(input)).pathname;
      if (path === '/never') return new Promise(() => undefined);
      return files[path] === undefined
        ? new Response('not found', { status: 404 })
        : new Response(files[path]);
    },
    caches: {
      open,
      keys: async () => [...caches.keys()],
      delete: async (name: string) => caches.delete(name),
      match: async (key: string | { url: string }) => {
        for (const cache of caches.values()) {
          const hit = await cache.match(key);
          if (hit) return hit;
        }
        return undefined;
      },
    },
    self: {
      location: { origin: ORIGIN },
      addEventListener: (type: string, handler: (event: unknown) => void) => {
        handlers[type] = handler;
      },
      skipWaiting: async () => undefined,
      clients: { claim: async () => undefined },
    },
  });
});

async function refresh() {
  let done: Promise<unknown> = Promise.resolve();
  handlers.message!({
    data: { type: 'refresh-offline' },
    waitUntil: (promise: Promise<unknown>) => {
      done = promise;
    },
  });
  await done;
}

function navigate(path: string) {
  let answer: Promise<unknown> = Promise.resolve();
  handlers.fetch!({
    request: { method: 'GET', mode: 'navigate', url: ORIGIN + path },
    respondWith: (promise: Promise<unknown>) => {
      answer = promise;
    },
    waitUntil: () => undefined,
  });
  return answer;
}

const kept = () => [...(caches.get('uchi-plus-offline')?.items.keys() ?? [])].sort();
const keptHtml = async () => (await caches.get('uchi-plus-offline')?.match('/offline'))?.text();

describe('圏外の画面の控え', () => {
  it('デプロイで JS が変わったら、HTML と JS を 1 組で入れ替えて古い分を消す', async () => {
    await refresh();
    expect(kept()).toEqual([`${ORIGIN}/_next/static/chunks/a1.js`, `${ORIGIN}/offline`]);

    files['/offline'] = html('b2.js');
    files['/_next/static/chunks/b2.js'] = 'b2';
    await refresh();
    expect(kept()).toEqual([`${ORIGIN}/_next/static/chunks/b2.js`, `${ORIGIN}/offline`]);
    expect(await keptHtml()).toContain('b2.js');
  });

  it('JS がひとつでも取れなければ、前の組をそのまま使う', async () => {
    await refresh();
    files['/offline'] = html('b2.js', 'c3.js');
    files['/_next/static/chunks/b2.js'] = 'b2';
    await refresh();
    expect(await keptHtml()).toContain('a1.js');
    expect(kept()).toContain(`${ORIGIN}/_next/static/chunks/a1.js`);
  });

  it('つながらないときは圏外の画面へ移し、控えがなければ予備の案内を出す', async () => {
    online = false;
    expect(await navigate('/home')).toEqual({ type: 'error' });

    online = true;
    await refresh();
    expect(await ((await navigate('/home')) as Response).text()).toBe('home');

    online = false;
    expect(await navigate('/home')).toEqual({ redirectedTo: '/offline?fallback=1', status: 302 });
    expect(await ((await navigate('/offline?fallback=1')) as Response).text()).toContain('a1.js');
  });

  it('返事が 10 秒来なければ圏外の画面へ移す。それまでは待つ', async () => {
    await refresh();
    vi.useFakeTimers();
    try {
      let answer: unknown = null;
      void navigate('/never').then((value) => (answer = value));
      await vi.advanceTimersByTimeAsync(9_900);
      expect(answer).toBeNull();
      await vi.advanceTimersByTimeAsync(200);
      expect(answer).toEqual({ redirectedTo: '/offline?fallback=1', status: 302 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('API と、圏外の画面以外のページは控えない', async () => {
    await refresh();
    await navigate('/home');
    const all = [...caches.values()].flatMap((cache) => [...cache.items.keys()]);
    expect(all.some((href) => href.endsWith('/home'))).toBe(false);

    const respondWith = vi.fn();
    handlers.fetch!({
      request: { method: 'GET', mode: 'cors', url: `${ORIGIN}/api/media` },
      respondWith,
    });
    expect(respondWith).not.toHaveBeenCalled();
  });
});
