import { cn } from '@/lib/cn';
import { CATEGORY_EMOJI, type CategoryId } from '@/lib/types';
import { MemberDot } from '@/components/ui/member-dot';
import type { MemberColor } from '@/lib/types';

const SIZES = {
  sm: 'h-9 w-9 rounded-xl text-base',
  md: 'h-11 w-11 rounded-[14px] text-xl',
  lg: 'h-14 w-14 rounded-2xl text-[28px]',
};

/**
 * カテゴリの絵文字を角丸の四角に入れたもの。
 * dotColor を渡すと右下に「払った人」の色の点を付ける。
 */
export function CategoryIcon({
  categoryId,
  size = 'md',
  dotColor,
  className,
}: {
  categoryId: CategoryId;
  size?: keyof typeof SIZES;
  /** undefined なら点を出さない。null は「以前のメンバー」の灰色 */
  dotColor?: MemberColor | null;
  className?: string;
}) {
  return (
    <span className={cn('relative shrink-0', className)} aria-hidden>
      <span
        className={cn(
          'flex items-center justify-center bg-surface-muted leading-none',
          SIZES[size],
        )}
      >
        {CATEGORY_EMOJI[categoryId]}
      </span>
      {dotColor !== undefined ? (
        <MemberDot
          color={dotColor}
          size="lg"
          className="absolute -bottom-0.5 -right-0.5 ring-[2.5px] ring-surface"
        />
      ) : null}
    </span>
  );
}
