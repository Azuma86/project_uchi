import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCurrentUser, getSessionContext } from '@/lib/auth/session';
import { OnboardingForms } from '@/features/family/onboarding-forms';
import { AppMark } from '@/components/ui/app-mark';
import { BrandBackdrop } from '@/components/ui/brand-backdrop';
import { SignOutButton } from '@/features/auth/sign-out-button';

export const metadata: Metadata = { title: 'はじめる' };
export const dynamic = 'force-dynamic';

export default async function OnboardingPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const session = await getSessionContext();
  if (session) redirect('/home');

  return (
    <main className="relative isolate mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-8 px-5 py-10">
      <BrandBackdrop />
      <header className="animate-in flex flex-col items-center gap-4 text-center">
        <span className="rounded-[20px] shadow-brand">
          <AppMark size={60} />
        </span>
        <div>
          <h1 className="text-[22px] font-extrabold tracking-tight text-ink">はじめる準備をしましょう</h1>
          <p className="mt-1 text-sm text-ink-soft">新しくはじめるか、招待コードで参加してください。</p>
        </div>
      </header>

      <div className="animate-in rounded-[24px] border border-line/70 bg-surface/90 p-5 shadow-raised backdrop-blur">
        <OnboardingForms />
      </div>

      <div className="text-center">
        <SignOutButton variant="ghost" size="sm" />
      </div>
    </main>
  );
}
