import { cn } from '@/lib/cn';
import { initials } from '@/lib/format';
import { colorClass } from '@/lib/members';
import type { MemberColor } from '@/lib/types';

const SIZES = {
  sm: 'h-7 w-7 text-xs',
  md: 'h-9 w-9 text-sm',
  lg: 'h-12 w-12 text-base',
  xl: 'h-16 w-16 text-xl',
};

/** 名前から安定した色を選ぶ (同じ人はいつも同じ色) */
const TONES = [
  'bg-brand-soft text-brand-dark',
  'bg-accent-soft text-accent',
  'bg-info-soft text-info',
  'bg-warn-soft text-warn',
];

function toneFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) % 997;
  return TONES[hash % TONES.length]!;
}

export function Avatar({
  displayName,
  photoUrl,
  size = 'md',
  color,
  className,
}: {
  displayName: string;
  photoUrl?: string | null;
  size?: keyof typeof SIZES;
  /** ふたりの色。指定するとその色で塗る (誰の記録かを色でそろえるため) */
  color?: MemberColor | null;
  className?: string;
}) {
  if (photoUrl) {
    return (
      <img
        src={photoUrl}
        alt=""
        referrerPolicy="no-referrer"
        className={cn(
          'shrink-0 rounded-full object-cover',
          SIZES[size],
          color && 'ring-2 ring-offset-2 ring-offset-surface',
          color === 'blue' && 'ring-brand',
          color === 'coral' && 'ring-coral',
          className,
        )}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-bold',
        SIZES[size],
        color ? `${colorClass(color).soft} ${colorClass(color).text}` : toneFor(displayName),
        className,
      )}
    >
      {initials(displayName)}
    </span>
  );
}

/** ふたりのアバターを少し重ねて並べる (「ふたりで使っている」ことを示す) */
export function AvatarPair({
  members,
  size = 'md',
  className,
}: {
  members: { userId: string; displayName: string; photoUrl: string | null; color: MemberColor | null }[];
  size?: keyof typeof SIZES;
  className?: string;
}) {
  return (
    <span className={cn('flex shrink-0 items-center', className)} aria-hidden>
      {members.slice(0, 2).map((member, index) => (
        <Avatar
          key={member.userId}
          displayName={member.displayName}
          photoUrl={member.photoUrl}
          // 写真のときは色の輪を付けない (重ねるための白い輪とぶつかるため)
          color={member.photoUrl ? null : member.color}
          size={size}
          className={cn('ring-[2.5px] ring-surface', index > 0 && '-ml-2.5')}
        />
      ))}
    </span>
  );
}
