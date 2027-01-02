import { APP_THEME_COLOR, APP_THEME_COLOR_DARK } from '@/lib/constants';

/**
 * 表示テーマ (ライト / ブラック)。
 *
 * - 選んだ設定は端末ごとに localStorage に置く。サーバーに置かないのは、
 *   相手の画面を変えないためと、圏外の画面 (/offline、静的なページ) でも同じ表示にするため。
 * - 実際の色は globals.css の `:root[data-theme='dark']` が持つ。
 *   <html> に data-theme を付けるのは THEME_SCRIPT だけで、画面の部品からは直接さわらない。
 */
export const THEME_PREFERENCES = ['system', 'light', 'dark'] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

export const THEME_STORAGE_KEY = 'uchi-plus:theme';
/** 設定画面から THEME_SCRIPT へ「変えた」と伝えるイベント */
export const THEME_EVENT = 'uchi-plus:theme';

export function isThemePreference(value: unknown): value is ThemePreference {
  return THEME_PREFERENCES.some((preference) => preference === value);
}

/**
 * <head> で、最初の描画より前に動かすスクリプト (あとから付けると一瞬白い画面が見えるため)。
 *
 * 読み込み後も残り、設定の変更・端末の切り替え・別のタブでの変更に合わせて付け直す。
 * theme-color の <meta> もここで作る。Next.js の viewport に任せると、
 * 手で選んだテーマに合わせて書き換えた値を React が戻すことがある。
 */
export const THEME_SCRIPT = `(function(key,eventName,colors){
var root=document.documentElement,media=matchMedia('(prefers-color-scheme: dark)'),preference;
function read(){try{var v=localStorage.getItem(key);return v==='light'||v==='dark'?v:'system'}catch(e){return 'system'}}
function apply(){
var theme=preference==='system'?(media.matches?'dark':'light'):preference;
root.setAttribute('data-theme',theme);
root.setAttribute('data-theme-preference',preference);
var meta=document.querySelector('meta[name="theme-color"]');
if(!meta){meta=document.createElement('meta');meta.setAttribute('name','theme-color');document.head.appendChild(meta)}
meta.setAttribute('content',colors[theme]);
}
preference=read();apply();
media.addEventListener('change',apply);
addEventListener('storage',function(e){if(e.key===key||e.key===null){preference=read();apply()}});
addEventListener(eventName,function(e){preference=e.detail;apply()});
})(${JSON.stringify(THEME_STORAGE_KEY)},${JSON.stringify(THEME_EVENT)},${JSON.stringify({
  light: APP_THEME_COLOR,
  dark: APP_THEME_COLOR_DARK,
})})`;

/** いまの設定。まだ分からないとき (サーバーでの描画) は null */
export function readThemePreference(): ThemePreference | null {
  const value = document.documentElement.getAttribute('data-theme-preference');
  return isThemePreference(value) ? value : null;
}

export function saveThemePreference(preference: ThemePreference) {
  try {
    if (preference === 'system') localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // 保存できない端末でも、開いている間は選んだ表示にする
  }
  window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: preference }));
}

/** 設定が変わったら知らせる。THEME_SCRIPT が先に聞いているので、呼ばれた時点で <html> は新しい */
export function subscribeThemePreference(onChange: () => void) {
  window.addEventListener(THEME_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(THEME_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}
