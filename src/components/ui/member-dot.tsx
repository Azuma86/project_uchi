import { cn } from '@/lib/cn';
import { colorClass } from '@/lib/members';
import type { MemberColor } from '@/lib/types';

const SIZES = {
  sm: 'h-2 w-2',
  md: 'h-2.5 w-2.5',
  lg: 'h-3 w-3',
};

/** 誰の担当・誰が払ったかを示す色の点 */
export function MemberDot({
  color,
  size = 'md',
  className,
}: {
  color: MemberColor | null;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn('inline-block shrink-0 rounded-full', SIZES[size], colorClass(color).solid, className)}
    />
  );
}

/** 折半を示す、左右で 2 色の点 */
export function SplitDot({ size = 'md', className }: { size?: keyof typeof SIZES; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('inline-flex shrink-0 overflow-hidden rounded-full', SIZES[size], className)}
    >
      <span className="h-full w-1/2 bg-brand" />
      <span className="h-full w-1/2 bg-coral" />
    </span>
  );
}
