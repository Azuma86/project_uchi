import { burdenPercent } from '@/lib/money/balance';
import { formatYen } from '@/lib/format';
import { colorClass, type MemberView } from '@/lib/members';
import { MemberDot } from '@/components/ui/member-dot';
import { Yen } from '@/components/ui/yen';
import { cn } from '@/lib/cn';

/**
 * ふたりの負担のバランス (横棒)。
 *
 * 「どちらが多い・少ない」と評価する言葉は出さない。金額と割合だけを並べて、
 * 話し合いの材料にしてもらう (責めない見せ方)。
 * 棒は 2 人分を少しすき間をあけて並べ、左右の金額の表示と位置をそろえる。
 */
export function BurdenBar({
  members,
  burdenByMember,
}: {
  members: MemberView[];
  burdenByMember: Record<string, number>;
}) {
  const shown = members.slice(0, 2);
  const total = shown.reduce((sum, m) => sum + (burdenByMember[m.userId] ?? 0), 0);
  const [first, second] = shown;
  const firstPercent = first ? burdenPercent(burdenByMember[first.userId] ?? 0, total) : null;
  // 四捨五入で合計が 101% にならないよう、2 人目は残りで出す
  const percents = firstPercent === null ? [null, null] : [firstPercent, 100 - firstPercent];

  return (
    <div className="flex flex-col gap-3">
      <div
        className="flex h-2.5 w-full gap-[3px] overflow-hidden rounded-full bg-surface-muted"
        role="img"
        aria-label={shown
          .map((m, i) => `${m.label} ${formatYen(burdenByMember[m.userId] ?? 0)} (${percents[i] ?? 0}%)`)
          .join('、')}
      >
        {total > 0
          ? shown.map((member, i) =>
              (percents[i] ?? 0) > 0 ? (
                <span
                  key={member.userId}
                  className={cn('h-full rounded-full', colorClass(member.color).solid)}
                  style={{ width: `${percents[i] ?? 0}%` }}
                />
              ) : null,
            )
          : null}
      </div>
      <div className="flex justify-between gap-3">
        {shown.map((member, i) => (
          <div
            key={member.userId}
            className={cn('flex min-w-0 flex-col gap-0.5', i === 1 && 'items-end text-right')}
          >
            <span className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-soft">
              {i === 0 ? <MemberDot color={member.color} /> : null}
              <span className="truncate">{member.label}</span>
              {i === 1 ? <MemberDot color={member.color} /> : null}
            </span>
            <span className="flex items-baseline gap-1.5">
              {i === 1 && percents[i] !== null ? <Percent value={percents[i]!} /> : null}
              <Yen value={burdenByMember[member.userId] ?? 0} className="text-lg font-bold text-ink" />
              {i === 0 && percents[i] !== null ? <Percent value={percents[i]!} /> : null}
            </span>
          </div>
        ))}
        {second === undefined && first ? (
          <span className="self-end text-xs text-ink-faint">パートナーの参加待ち</span>
        ) : null}
      </div>
    </div>
  );
}

function Percent({ value }: { value: number }) {
  return <span className="tabular text-xs font-semibold text-ink-faint">{value}%</span>;
}
