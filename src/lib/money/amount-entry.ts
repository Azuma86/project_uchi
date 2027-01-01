import { MAX_YEN_AMOUNT } from '@/lib/constants';
import { formatNumber } from '@/lib/format';

/**
 * 記録画面のテンキーの入力 (純粋関数)。
 *
 * レシートを足しながら入れられるよう、「1,280 + 540」のように足す数を並べて持つ。
 * 最後の要素が入力中の数で、'' は「＋を押したばかりで、まだ数字がない」こと。
 * 保存するのは合計 (totalOf) だけで、式は残さない。
 */
export type AmountEntry = readonly string[];

export const AMOUNT_KEYS = [
  '0', '00', '1', '2', '3', '4', '5', '6', '7', '8', '9', '+', 'back',
] as const;
export type AmountKey = (typeof AMOUNT_KEYS)[number];

export const EMPTY_AMOUNT: AmountEntry = [''];

/** 式に出す数の個数。これより前は「…」にまとめる (狭い画面で新しい方が切れないように) */
const MAX_VISIBLE_TERMS = 3;

export function amountEntryFrom(amount: number | null): AmountEntry {
  return amount ? [String(amount)] : EMPTY_AMOUNT;
}

export function totalOf(entry: AmountEntry): number {
  return entry.reduce((sum, term) => sum + Number(term), 0);
}

/** キーを 1 つ押したあとの入力。受け付けられないキーなら、そのまま返す。 */
export function pressAmountKey(entry: AmountEntry, key: AmountKey): AmountEntry {
  const terms = entry.slice(0, -1);
  const current = entry[entry.length - 1] ?? '';

  if (key === 'back') {
    if (current) return [...terms, current.slice(0, -1)];
    return terms.length > 0 ? terms : EMPTY_AMOUNT;
  }
  if (key === '+') return current ? [...entry, ''] : entry;

  const next = [...terms, (current + key).replace(/^0+/, '')];
  return totalOf(next) > MAX_YEN_AMOUNT ? entry : next;
}

/** 合計の上に出す式 ("1,280 + 540")。足し算をしていなければ null */
export function formatAmountExpression(entry: AmountEntry): string | null {
  if (entry.length < 2) return null;
  const visible = entry
    .slice(-MAX_VISIBLE_TERMS)
    .map((term) => (term ? formatNumber(Number(term)) : ''));
  if (entry.length > MAX_VISIBLE_TERMS) visible.unshift('…');
  return visible.join(' + ').trimEnd();
}
