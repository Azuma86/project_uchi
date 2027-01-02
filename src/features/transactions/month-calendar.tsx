'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { CATEGORY_COLOR_CLASS } from '@/lib/category-colors';
import { cn } from '@/lib/cn';
import type { CalendarLabel } from '@/lib/money/calendar';

export type CalendarCellView = {
  dayKey: string;
  dayOfMonth: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  /** 「1月27日 水曜日、支出 食費と外食」のような読み上げ用の文 */
  ariaLabel: string;
  /** 選んだときに読み上げる文。内訳を全部読み上げると長いので、件数と合計だけにする */
  summary: string;
  labels: CalendarLabel[];
  /** ラベルに出しきれなかった数 */
  hidden: number;
  /** 選んだときに下に出す内訳 (サーバーで描いておき、押しても通信しない) */
  panel: ReactNode;
};

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'] as const;

/** 色はカテゴリ、形は種類を表す。ここでは形の違いだけを説明する */
const LEGEND: { sample: CalendarLabel; label: string }[] = [
  { sample: { kind: 'spending', text: '食費', categoryId: 'food' }, label: '支出' },
  { sample: { kind: 'posted', text: '家賃', categoryId: 'rent' }, label: '引き落とし' },
  { sample: { kind: 'planned', text: '家賃', categoryId: 'rent' }, label: '予定・入力待ち' },
];

/**
 * 月のカレンダーと、選んだ日の内訳。
 *
 * 選んだ日は URL の `day` だけで持つ。記録の詳細から戻ったときも同じ日が選ばれる。
 * その月に無い日付は無視する (2/30 のような値もマス目に無いので外れる)。
 */
export function MonthCalendar({
  weeks,
  defaultDay,
}: {
  weeks: CalendarCellView[][];
  /** `day` の指定が無いときに選ぶ日 (今月なら今日) */
  defaultDay: string | null;
}) {
  const requested = useSearchParams().get('day');
  const cells = weeks.flat().filter((cell) => cell.inCurrentMonth);
  const selected =
    cells.find((cell) => cell.dayKey === requested) ?? cells.find((cell) => cell.dayKey === defaultDay);

  /*
   * 小さい画面では内訳が下のナビに隠れ、押しても何も起きないように見える。
   * 押したときだけ、見出しと 1 行目が見えるところまで送る (内訳が長くてもカレンダーは隠さない)。
   */
  const panelTop = useRef<HTMLSpanElement>(null);
  const tapped = useRef(false);
  const revealPanel = () => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    panelTop.current?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
  };
  const selectedKey = selected?.dayKey;
  useEffect(() => {
    if (!tapped.current) return;
    tapped.current = false;
    revealPanel();
  }, [selectedKey]);

  const select = (dayKey: string) => {
    if (dayKey === selectedKey) {
      revealPanel();
      return;
    }
    tapped.current = true;
    const url = new URL(window.location.href);
    url.searchParams.set('day', dayKey);
    // Next.js のルーターと連動し、ページは読み直されない
    window.history.replaceState(null, '', `${url.pathname}${url.search}`);
  };

  return (
    <div className="flex flex-col gap-5">
      <section
        aria-label="カレンダー"
        className="rounded-[24px] border border-line/70 bg-surface p-2 shadow-card sm:p-4"
      >
        <div className="grid grid-cols-7 pb-1" aria-hidden>
          {WEEKDAYS.map((weekday) => (
            <span key={weekday} className="py-1 text-center text-xs font-semibold text-ink-faint">
              {weekday}
            </span>
          ))}
        </div>
        {weeks.map((week) => (
          <div key={week[0]?.dayKey} className="grid grid-cols-7 border-t border-line/60 py-0.5">
            {week.map((cell) =>
              cell.inCurrentMonth ? (
                <button
                  key={cell.dayKey}
                  type="button"
                  aria-label={cell.ariaLabel}
                  aria-pressed={cell === selected}
                  aria-current={cell.isToday ? 'date' : undefined}
                  onClick={() => select(cell.dayKey)}
                  className={cn(
                    'flex min-h-[52px] min-w-0 flex-col items-center gap-0.5 rounded-xl px-px pb-1 pt-0.5 min-[380px]:px-0.5 sm:px-1.5',
                    cell === selected ? 'bg-surface-muted' : 'hover:bg-surface-muted/60',
                  )}
                >
                  <DayNumber value={cell.dayOfMonth} isToday={cell.isToday} isSelected={cell === selected} />
                  {cell.labels.map((label, index) => (
                    <Label key={index} label={label} className="w-full" />
                  ))}
                  {cell.hidden > 0 ? (
                    <span className="tabular text-[10px] font-semibold leading-none text-ink-soft">
                      +{cell.hidden}
                    </span>
                  ) : null}
                </button>
              ) : (
                <span
                  key={cell.dayKey}
                  aria-hidden
                  className="tabular flex min-h-[52px] justify-center pt-0.5 text-[13px] leading-6 text-ink-faint"
                >
                  {cell.dayOfMonth}
                </span>
              ),
            )}
          </div>
        ))}
        <ul
          // 見本の形の説明なので、読み上げには出さない (各日の読み上げに種類が入っている)
          aria-hidden
          className="flex flex-wrap justify-center gap-x-4 gap-y-1.5 border-t border-line/70 px-2 pb-1 pt-3"
        >
          {LEGEND.map(({ sample, label }) => (
            <li key={label} className="flex items-center gap-1.5 text-xs text-ink-soft">
              <Label label={sample} className="w-8" />
              {label}
            </li>
          ))}
        </ul>
      </section>

      <p aria-live="polite" className="sr-only">
        {selected?.summary}
      </p>
      <div className="relative">
        <span
          ref={panelTop}
          aria-hidden
          className="pointer-events-none absolute top-0 h-28 w-px scroll-mb-[calc(88px+env(safe-area-inset-bottom))]"
        />
        {selected ? (
          selected.panel
        ) : (
          <p className="py-4 text-center text-sm text-ink-faint">日を選ぶと内訳が出ます</p>
        )}
      </div>
    </div>
  );
}

function DayNumber({
  value,
  isToday,
  isSelected,
}: {
  value: number;
  isToday: boolean;
  isSelected: boolean;
}) {
  return (
    <span
      className={cn(
        'tabular flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[13px]',
        isSelected
          ? 'border-ink bg-ink font-bold text-on-ink'
          : isToday
            ? 'border-ink font-bold text-ink'
            : 'border-transparent font-medium text-ink',
      )}
    >
      {value}
    </span>
  );
}

/**
 * マス目のラベル。色はカテゴリ、形は種類を表す。
 * 支出 = 塗り / 引き落とし = 塗り + 左の線 / 未記録の引き落とし = 点線の枠 / 精算 = 濃い緑。
 */
function Label({ label, className }: { label: CalendarLabel; className: string }) {
  const color = label.kind === 'settlement' ? null : CATEGORY_COLOR_CLASS[label.categoryId];
  return (
    <span
      aria-hidden
      className={cn(
        'flex h-4 min-w-0 shrink-0 items-center overflow-hidden whitespace-nowrap rounded-[5px] text-[10px] font-bold leading-none tracking-tighter min-[380px]:tracking-normal min-[410px]:text-[11px] sm:h-5 sm:text-xs',
        className,
        color?.text,
        label.kind === 'spending' && color?.fill,
        label.kind === 'posted' && cn('border-l-[3px]', color?.fill, color?.border),
        label.kind === 'planned' && cn('border border-dashed bg-surface', color?.border),
        label.kind === 'settlement' && 'bg-accent text-on-accent',
      )}
    >
      {/* 入りきらない名前は「…」を付けずに切る (狭いマス目で 1 文字でも多く見せる) */}
      <span className="mx-auto">{label.text}</span>
    </span>
  );
}
