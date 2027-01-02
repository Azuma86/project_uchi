/**
 * アプリ全体で使う定数。
 * アプリ名を変えたい場合はここ 1 箇所を書き換えれば全画面・manifest・
 * メタデータへ反映される。
 */
export const APP_NAME = 'UCHI+';
export const APP_NAME_JA = 'ウチプラス';
export const APP_DESCRIPTION =
  'カップル・夫婦のための、ふたりのお金の管理アプリ。家賃・光熱費・食費などの負担と立替をかんたんに分けられます。';

/**
 * 画面に出す短いキャッチコピー。
 * ログイン画面のような狭い幅でも 1 行に収まる長さ (全角 18 文字) にしてある。
 * 説明文 (APP_DESCRIPTION) は manifest とメタデータ専用。
 */
export const APP_TAGLINE = 'ふたりのお金を、かんたんに';
export const APP_SHORT_NAME = 'UCHI+';

/** 表示・入力で使うタイムゾーン。DB には常に UTC で保存する。 */
export const APP_TIME_ZONE = 'Asia/Tokyo';

/** 通貨。日本円は小数点以下を持たない。 */
export const APP_CURRENCY = 'JPY';

/** 1 件の記録に入れられる金額の上限 (円) */
export const MAX_YEN_AMOUNT = 10_000_000;

/** テーマカラー (PWA manifest / ブラウザ UI と揃える) */
export const APP_THEME_COLOR = '#f6f5f1';
/** ブラックのときのテーマカラー。globals.css の --color-canvas (data-theme='dark') と同じ値。 */
export const APP_THEME_COLOR_DARK = '#000000';
/** ベースカラー = オーシャンブルー。globals.css の --color-brand と同じ値。 */
export const APP_BRAND_COLOR = '#0b72b5';
