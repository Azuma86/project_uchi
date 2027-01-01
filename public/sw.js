/*
 * UCHI+ Service Worker
 *
 * 目的:
 *   1. PWA として「ホーム画面に追加」できる条件を満たす (fetch ハンドラが必要)
 *   2. アイコンなど静的ファイルの再取得を減らす
 *   3. 圏外でも記録できるように、圏外の記録画面 (/offline) を出す
 *
 * 方針:
 *   ふたりの記録は「常に最新であること」が重要なので、
 *   HTML と API は必ずネットワークを優先する (キャッシュしない)。
 *   古い残高を見せてしまう方が害が大きいため。
 *   例外は /offline だけ。個人の情報を含まない静的なページなので、端末に控えてよい。
 *   設計は docs/adr/009-offline-entry.md を参照。
 */

const STATIC_CACHE = 'uchi-plus-v3';
const STATIC_ASSETS = [
  '/offline.html',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
];

/** /offline の HTML と、それが使う JS/CSS の 1 組だけを入れる */
const OFFLINE_CACHE = 'uchi-plus-offline';
const OFFLINE_PATH = '/offline';

/** 画面の返事を待つ時間。Cloud Run の起動待ち (数秒) では切れない長さにする */
const NAVIGATION_TIMEOUT_MS = 10_000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      // 圏外の画面は控えられなくても、次に開いたときにまた試すので、インストールは止めない
      .then(() => refreshOffline())
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== STATIC_CACHE && key !== OFFLINE_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'refresh-offline') event.waitUntil(refreshOffline());
});

let refreshing = null;

/** 圏外の画面の控えを新しくする。同時に 2 つ走らせない。失敗したら前の控えをそのまま使う */
function refreshOffline() {
  refreshing ??= replaceOfflineCopy()
    .catch(() => undefined)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/**
 * JS/CSS をすべて取り終えてから HTML を入れ替え、最後に使わなくなった分を消す。
 * 途中で通信が切れても、「新しい HTML と古い JS」の組み合わせは残らない。
 */
async function replaceOfflineCopy() {
  const response = await fetch(OFFLINE_PATH, { cache: 'no-store' });
  if (!response.ok || response.redirected) return;
  const html = await response.clone().text();
  const assets = [...new Set(html.match(/\/_next\/static\/[^"'\\\s<>)]+/g) ?? [])];
  if (assets.length === 0) return;

  const cache = await caches.open(OFFLINE_CACHE);
  await Promise.all(
    assets.map(async (asset) => {
      // ファイル名に中身のハッシュが入っているので、同じ名前なら取り直さなくてよい
      if (await cache.match(asset)) return;
      const file = (await caches.match(asset)) ?? (await fetch(asset));
      if (!file.ok) throw new Error(`${asset}: ${file.status}`);
      await cache.put(asset, file);
    }),
  );
  await cache.put(OFFLINE_PATH, response);

  const keep = new Set([OFFLINE_PATH, ...assets].map((path) => new URL(path, self.location.origin).href));
  const stale = (await cache.keys()).filter((request) => !keep.has(request.url));
  await Promise.all(stale.map((request) => cache.delete(request)));
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // 署名付き URL などは触らない

  // 認証・API は常にネットワーク
  if (url.pathname.startsWith('/api/')) return;

  // 静的アセットはキャッシュ優先
  if (url.pathname.startsWith('/icons/') || url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ??
          fetch(request).then((response) => {
            // エラーの返事を控えると、直ったあとも壊れたままになる
            if (response.ok) {
              const copy = response.clone();
              event.waitUntil(caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy)));
            }
            return response;
          }),
      ),
    );
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(url.pathname === OFFLINE_PATH ? offlinePage(request) : page(request));
  }
});

/** 圏外の画面は控えを優先する (圏外で開くものなので、通信を待たせない) */
async function offlinePage(request) {
  const cache = await caches.open(OFFLINE_CACHE);
  return (await cache.match(OFFLINE_PATH)) ?? fetch(request).catch(() => lastResort());
}

/** ページはネットワーク優先。つながらない・返事が遅すぎるときは、圏外の画面へ移る */
async function page(request) {
  let timer;
  try {
    return await Promise.race([
      fetch(request),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), NAVIGATION_TIMEOUT_MS);
      }),
    ]);
  } catch {
    const cache = await caches.open(OFFLINE_CACHE);
    // URL と中身を食い違わせないよう、返事を差し替えずに /offline へ移す。
    // fallback の印は「開けなくて来た」しるし (offline-screen.tsx が行き来を繰り返さないため)
    return (await cache.match(OFFLINE_PATH))
      ? Response.redirect(`${OFFLINE_PATH}?fallback=1`, 302)
      : lastResort();
  } finally {
    clearTimeout(timer);
  }
}

/** 圏外の画面の控えもないとき (初めて開いた直後など) */
async function lastResort() {
  return (await caches.match('/offline.html')) ?? Response.error();
}
