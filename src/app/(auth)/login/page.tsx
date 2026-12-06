import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { LoginForm } from '@/features/auth/login-form';
import { getCurrentUser } from '@/lib/auth/session';
import { APP_NAME, APP_TAGLINE } from '@/lib/constants';
import { AppMark } from '@/components/ui/app-mark';
import { BrandBackdrop } from '@/components/ui/brand-backdrop';

export const metadata: Metadata = { title: 'ログイン' };

// Cookie を読むのでリクエストごとに描画する
export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect('/');

  return (
    <main className="relative isolate mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-8 px-5 py-10">
      <BrandBackdrop />
      <header className="animate-in flex flex-col items-center gap-4 text-center">
        <span className="rounded-[22px] shadow-brand">
          <AppMark size={72} />
        </span>
        <div>
          <h1 className="text-[28px] font-extrabold tracking-tight text-ink">{APP_NAME}</h1>
          {/*
            キャッチコピーは必ず 1 行に収める。
            折り返すと見た目が崩れるので、狭い画面では文字を少しだけ詰める。
          */}
          <p className="mt-1 whitespace-nowrap text-[clamp(13px,3.8vw,15px)] font-semibold text-ink-soft">
            {APP_TAGLINE}
          </p>
        </div>
      </header>

      <div className="animate-in rounded-[24px] border border-line/70 bg-surface/90 p-5 shadow-raised backdrop-blur">
        <LoginForm />
      </div>

      {/* text-balance で行長をそろえる (手動の <br> だと幅によって端数が出る) */}
      <p className="text-center text-xs leading-relaxed text-balance text-ink-faint">
        招待された人だけが使えるプライベートアプリです。ログイン後、ふたりのペアをつくるか招待コードで参加してください。
      </p>
    </main>
  );
}
