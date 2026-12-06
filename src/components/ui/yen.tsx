import { cn } from '@/lib/cn';
import { formatYen } from '@/lib/format';

/**
 * 金額の表示。
 *
 * 「¥」を数字より小さくして、数字そのものが目に入るようにする
 * (家計簿アプリで金額をひと目で読めるようにするための定番の組み方)。
 * 読み上げでは「¥38,481」をそのまま読ませる。
 */
export function Yen({
  value,
  className,
  signClassName,
}: {
  value: number;
  className?: string;
  /** ¥ の見た目を変えたいとき (例: 色を変える) */
  signClassName?: string;
}) {
  const rounded = Math.round(value);
  const digits = new Intl.NumberFormat('ja-JP').format(Math.abs(rounded));
  return (
    <span className={cn('tabular whitespace-nowrap', className)}>
      <span className="sr-only">{formatYen(rounded)}</span>
      <span aria-hidden>
        {rounded < 0 ? '−' : ''}
        <span className={cn('mr-[0.1em] text-[0.68em] font-semibold', signClassName)}>
          ¥
        </span>
        {digits}
      </span>
    </span>
  );
}
