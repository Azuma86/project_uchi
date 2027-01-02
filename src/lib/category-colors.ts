import type { CategoryId } from '@/lib/types';

/**
 * カレンダーのラベルに使うカテゴリの色。
 *
 * カテゴリは 20 個あるので、近いものどうしで 10 色を使い回す (はじめに出る 12 個はなるべく重ねない)。
 * 色だけでは見分けられないので、必ずカテゴリや固定費の名前と一緒に使う。
 * 青とコーラルは「誰の分か」の色なので、ここには入れない。
 *
 * Tailwind はソースの文字列からクラスを拾うので、クラス名は必ず完全な形で書く。
 */
type Hue = { fill: string; text: string; border: string };

const HUES = {
  lime: { fill: 'bg-cat-lime', text: 'text-cat-lime-ink', border: 'border-cat-lime-ink' },
  yellow: { fill: 'bg-cat-yellow', text: 'text-cat-yellow-ink', border: 'border-cat-yellow-ink' },
  pink: { fill: 'bg-cat-pink', text: 'text-cat-pink-ink', border: 'border-cat-pink-ink' },
  violet: { fill: 'bg-cat-violet', text: 'text-cat-violet-ink', border: 'border-cat-violet-ink' },
  amber: { fill: 'bg-cat-amber', text: 'text-cat-amber-ink', border: 'border-cat-amber-ink' },
  cyan: { fill: 'bg-cat-cyan', text: 'text-cat-cyan-ink', border: 'border-cat-cyan-ink' },
  fuchsia: { fill: 'bg-cat-fuchsia', text: 'text-cat-fuchsia-ink', border: 'border-cat-fuchsia-ink' },
  mint: { fill: 'bg-cat-mint', text: 'text-cat-mint-ink', border: 'border-cat-mint-ink' },
  sand: { fill: 'bg-cat-sand', text: 'text-cat-sand-ink', border: 'border-cat-sand-ink' },
  slate: { fill: 'bg-cat-slate', text: 'text-cat-slate-ink', border: 'border-cat-slate-ink' },
} satisfies Record<string, Hue>;

export const CATEGORY_COLOR_CLASS: Record<CategoryId, Hue> = {
  food: HUES.lime,
  daily: HUES.yellow,
  dining: HUES.pink,
  rent: HUES.violet,
  utilities: HUES.amber,
  telecom: HUES.cyan,
  subscription: HUES.fuchsia,
  insurance: HUES.slate,
  transport: HUES.mint,
  furniture: HUES.sand,
  medical: HUES.sand,
  clothing: HUES.pink,
  hobby: HUES.fuchsia,
  travel: HUES.cyan,
  gift: HUES.pink,
  pet: HUES.amber,
  kids: HUES.yellow,
  education: HUES.mint,
  tax: HUES.slate,
  other: HUES.slate,
};
