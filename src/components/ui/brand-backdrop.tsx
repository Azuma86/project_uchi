/**
 * ログイン・はじめる画面の背景。
 * ベースカラーの青をぼかして敷き、やわらかい印象を出す。
 * コーラルは「ふたりのうちの 1 人」を示す色なので、飾りには使わない。
 * 飾りなので読み上げからは外し、文字のコントラストに影響しないよう十分に薄くする。
 */
export function BrandBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <div className="absolute -left-32 -top-32 h-96 w-96 rounded-full bg-brand/[0.13] blur-3xl" />
      <div className="absolute -bottom-40 -right-32 h-[28rem] w-[28rem] rounded-full bg-brand-soft blur-3xl" />
    </div>
  );
}
