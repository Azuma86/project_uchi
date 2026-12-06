/**
 * 画面を切り替えたときに、データを読み終えるまで出す骨組み。
 *
 * どの画面も Firestore を読んでから描くので、何も出さないと「押しても反応しない」ように見える。
 * レイアウト (サイドバー・下のナビ) は残したまま、本文だけをこの骨組みに差し替える。
 */
export default function Loading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="sr-only">読み込んでいます</span>
      <div className="sticky top-0 z-20 border-b border-line/70 bg-canvas/80 backdrop-blur-xl">
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center gap-3 px-4">
          <div className="skeleton h-7 w-7 rounded-lg md:hidden" />
          <div className="skeleton h-5 w-24" />
        </div>
      </div>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pb-8 pt-4" aria-hidden>
        <div className="rounded-[24px] border border-line/70 bg-surface p-5 shadow-card">
          <div className="skeleton h-4 w-32" />
          <div className="skeleton mt-3 h-10 w-48" />
          <div className="skeleton mt-5 h-2.5 w-full rounded-full" />
          <div className="mt-4 flex justify-between">
            <div className="skeleton h-9 w-24" />
            <div className="skeleton h-9 w-24" />
          </div>
        </div>
        <div>
          <div className="skeleton mb-3 h-4 w-24" />
          <div className="rounded-card border border-line/70 bg-surface shadow-card">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-3 border-b border-line/70 px-4 py-3 last:border-0">
                <div className="skeleton h-11 w-11 rounded-[14px]" />
                <div className="flex-1">
                  <div className="skeleton h-4 w-2/5" />
                  <div className="skeleton mt-2 h-3 w-3/5" />
                </div>
                <div className="skeleton h-5 w-16" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
