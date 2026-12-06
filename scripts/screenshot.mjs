// ローカルのアプリ（npm run dev:local）の画面を headless Chrome で撮る。依存パッケージなし（CDP を直接使う）。
// Claude が画像を見るときのトークンを抑えるため、既定は「表示範囲だけ・等倍（DPR 1）」。
//
// 使い方: node scripts/screenshot.mjs <出力先> <幅> <パス> [パス ...]
//   例:   node scripts/screenshot.mjs /tmp/shots 390 /home /add '/add#.keypad-1'
//   "パス#セレクタ" は読み込み後にそのセレクタをクリックする（カンマ区切りで複数）。
// 環境変数:
//   FULL=1        ページ全体を撮る（高さは MAXH まで、既定 2000）
//   DPR=2         解像度を上げる（細部の確認用。トークンは約 4 倍）
//   HEIGHT        表示範囲の高さ（既定: 幅 < 600 なら 844、それ以外は 900）
//   DARK=1        ダークモード
//   WAIT          各ページの読み込み後に待つミリ秒（既定 1200）
//   AFTERWAIT     クリック後に待つミリ秒（既定 0）
//   EVAL          撮る前に評価して結果を表示する JS 式
//   SHOT_USER     ログインするシードのユーザー（既定 taro@example.com）
//   BASE          アプリの URL（既定 http://localhost:3000）
//   CHROME        Chrome の実行ファイル
// ログイン状態は OS の一時フォルダの Chrome プロファイルに残る。
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const [outDir, widthArg, ...paths] = process.argv.slice(2);
if (!outDir || paths.length === 0) {
  console.error('usage: node scripts/screenshot.mjs <outDir> <width> <path> [path ...]');
  process.exit(2);
}
const width = Number(widthArg || 390);
const height = Number(process.env.HEIGHT ?? (width < 600 ? 844 : 900));
const dpr = Number(process.env.DPR ?? 1);
const full = Boolean(process.env.FULL);
const maxHeight = Number(process.env.MAXH ?? 2000);
const base = process.env.BASE ?? 'http://localhost:3000';
const user = process.env.SHOT_USER ?? 'taro@example.com';
const port = 9333;
mkdirSync(outDir, { recursive: true });

const chrome = spawn(
  process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${join(tmpdir(), `uchi-shot-profile-${user.split('@')[0]}`)}`,
    '--no-first-run',
    '--hide-scrollbars',
    '--lang=ja-JP',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

let ws;
try {
  let version;
  for (let i = 0; i < 50 && !version; i += 1) {
    try {
      version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    } catch {
      await sleep(200);
    }
  }
  if (!version) throw new Error('Chrome did not start (set CHROME to its path)');

  ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }));
  let nextId = 1;
  const pending = new Map();
  const listeners = [];
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    } else if (msg.method) {
      for (const listener of [...listeners]) listener(msg);
    }
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  const waitEvent = (name, sessionId, timeout = 15000) =>
    new Promise((resolve) => {
      const timer = setTimeout(resolve, timeout);
      listeners.push(function listener(msg) {
        if (msg.method === name && msg.sessionId === sessionId) {
          clearTimeout(timer);
          listeners.splice(listeners.indexOf(listener), 1);
          resolve(msg.params);
        }
      });
    });

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const s = (method, params) => send(method, params, sessionId);
  await s('Page.enable');
  await s('Runtime.enable');
  await s('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: dpr,
    mobile: width < 600,
  });
  if (process.env.DARK) {
    await s('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: 'dark' }],
    });
  }
  const evaluate = async (expression) =>
    (await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result
      .value;
  const go = async (path) => {
    const loaded = waitEvent('Page.loadEventFired', sessionId);
    await s('Page.navigate', { url: base + path });
    await loaded;
    await sleep(Number(process.env.WAIT ?? 1200));
  };

  // シードのユーザーでログイン（エミュレーター専用の固定パスワード。scripts/seed.ts と同じ）
  await go('/home');
  if ((await evaluate('location.pathname')) === '/login') {
    await evaluate(`(() => {
      const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
      set(document.querySelector('#email'), ${JSON.stringify(user)});
      set(document.querySelector('#password'), 'password123');
      document.querySelector('form button[type=submit]').click();
    })()`);
    for (let i = 0; i < 60; i += 1) {
      await sleep(500);
      if ((await evaluate('location.pathname')) !== '/login') break;
    }
    await sleep(1500);
  }

  for (const raw of paths) {
    const [path, clickSel] = raw.split('#');
    await go(path);
    if (clickSel) {
      for (const sel of clickSel.split(',')) {
        await evaluate(`document.querySelector(${JSON.stringify(sel)})?.click()`);
        await sleep(300);
      }
      await sleep(Number(process.env.AFTERWAIT ?? 0));
    }
    if (process.env.EVAL) console.log(JSON.stringify(await evaluate(process.env.EVAL)));
    const { cssContentSize } = await s('Page.getLayoutMetrics');
    const shot = await s('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: full,
      clip: {
        x: 0,
        y: 0,
        width,
        height: full ? Math.min(cssContentSize.height, maxHeight) : height,
        scale: 1,
      },
    });
    const name =
      (path.replace(/[/?=&]/g, '_') || 'root') + (clickSel ? '_act' : '') + `_${width}.png`;
    writeFileSync(join(outDir, name), Buffer.from(shot.data, 'base64'));
    console.log(join(outDir, name));
  }
} finally {
  ws?.close();
  chrome.kill();
}
