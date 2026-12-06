import { burdenPercent } from '@/lib/money/balance';
import { formatYen } from '@/lib/format';
import { colorClass, type MemberView } from '@/lib/members';
import { MemberDot } from '@/components/ui/member-dot';

/**
 * ふたりの負担のバランス (横棒)。
 *
 * 「どちらが多い・少ない」と評価する言葉は出さない。金額と割合だけを並べて、
 * 話し合いの材料にしてもらう (責めない見せ方)。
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
    <div className="flex flex-col gap-2">
      <div
        className="flex h-3 w-full overflow-hidden rounded-full bg-surface-muted"
        role="img"
        aria-label={shown
          .map((m, i) => `${m.label} ${formatYen(burdenByMember[m.userId] ?? 0)} (${percents[i] ?? 0}%)`)
          .join('、')}
      >
        {total > 0
          ? shown.map((member, i) => (
              <span
                key={member.userId}
                className={colorClass(member.color).solid}
                style={{ width: `${percents[i] ?? 0}%` }}
              />
            ))
          : null}
      </div>
      <div className="flex justify-between gap-3 text-sm">
        {shown.map((member, i) => (
          <div
            key={member.userId}
            className={i === 1 ? 'flex flex-col items-end text-right' : 'flex flex-col'}
          >
            <span className="flex items-center gap-1.5 text-ink-soft">
              {i === 0 ? <MemberDot color={member.color} /> : null}
              {member.label}
              {i === 1 ? <MemberDot color={member.color} /> : null}
            </span>
            <span className="tabular font-semibold text-ink">
              {formatYen(burdenByMember[member.userId] ?? 0)}
              {percents[i] !== null ? (
                <span className="ml-1 text-xs font-medium text-ink-faint">{percents[i]}%</span>
              ) : null}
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
