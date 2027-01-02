import { APP_THEME_COLOR, APP_THEME_COLOR_DARK } from '@/lib/constants';

/**
 * 表示テーマ (ライト / ブラック)。
 *
 * - はじめはライト。端末のダークモードには合わせない (設定で選んだ人だけブラックになる)。
 * - 選んだ設定は端末ごとに localStorage に置く。サーバーに置かないのは、
 *   相手の画面を変えないためと、圏外の画面 (/offline、静的なページ) でも同じ表示にするため。
 * - 実際の色は globals.css の `:root[data-theme='dark']` が持つ。
 *   <html> に data-theme を付けるのは THEME_SCRIPT だけで、画面の部品からは直接さわらない。
 */
export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'uchi-plus:theme';
/** 設定画面から THEME_SCRIPT へ「変えた」と伝えるイベント */
export const THEME_EVENT = 'uchi-plus:theme';

/**
 * <head> で、最初の描画より前に動かすスクリプト (あとから付けると一瞬白い画面が見えるため)。
 *
 * 読み込み後も残り、設定の変更・別のタブでの変更に合わせて付け直す。
 * theme-color の <meta> もここで作る。Next.js の viewport に任せると、
 * 選んだテーマに合わせて書き換えた値を React が戻すことがある。
 */
export const THEME_SCRIPT = `(function(key,eventName,colors){
function read(){try{return localStorage.getItem(key)==='dark'?'dark':'light'}catch(e){return 'light'}}
function apply(theme){
document.documentElement.setAttribute('data-theme',theme);
var meta=document.querySelector('meta[name="theme-color"]');
if(!meta){meta=document.createElement('meta');meta.setAttribute('name','theme-color');document.head.appendChild(meta)}
meta.setAttribute('content',colors[theme]);
}
apply(read());
addEventListener('storage',function(e){if(e.key===key||e.key===null)apply(read())});
addEventListener(eventName,function(e){apply(e.detail)});
})(${JSON.stringify(THEME_STORAGE_KEY)},${JSON.stringify(THEME_EVENT)},${JSON.stringify({
  light: APP_THEME_COLOR,
  dark: APP_THEME_COLOR_DARK,
})})`;

/** いまのテーマ */
export function readTheme(): Theme {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

export function saveTheme(theme: Theme) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // 保存できない端末でも、開いている間は選んだ表示にする
  }
  window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: theme }));
}

/** テーマが変わったら知らせる。THEME_SCRIPT が先に聞いているので、呼ばれた時点で <html> は新しい */
export function subscribeTheme(onChange: () => void) {
  window.addEventListener(THEME_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(THEME_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}
