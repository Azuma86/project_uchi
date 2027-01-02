import Link from 'next/link';
import { SearchIcon } from '@/components/ui/icons';

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-3 px-6 text-center">
      <span
        aria-hidden
        className="mb-2 flex h-16 w-16 items-center justify-center rounded-3xl bg-surface-muted text-ink-soft"
      >
        <SearchIcon size={30} />
      </span>
      <h1 className="text-xl font-extrabold text-ink">ページが見つかりません</h1>
      <p className="text-sm leading-relaxed text-balance text-ink-soft">
        URL が変わったか、アクセス権のないデータを開こうとした可能性があります。
      </p>
      <Link
        href="/"
        className="pressable mt-3 inline-flex min-h-[48px] items-center rounded-2xl bg-brand px-6 font-semibold text-on-brand shadow-brand"
      >
        ホームへ戻る
      </Link>
    </main>
  );
}
