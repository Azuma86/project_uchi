'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { signOut } from 'firebase/auth';
import { getFirebaseAuth } from '@/lib/firebase/client';
import { useOfflineEntries, useOfflineProfile } from '@/features/offline/use-offline-store';
import { clearOfflineProfile } from '@/lib/offline/profile';
import { useRuntimeConfig } from '@/components/providers/firebase-provider';
import { Button } from '@/components/ui/button';
import { ConfirmButton } from '@/components/ui/confirm-button';
import { LogoutIcon } from '@/components/ui/icons';

/**
 * ログアウト。
 * 1. サーバー側のセッション Cookie を破棄
 * 2. ブラウザ側の Firebase の状態も破棄 (残っていると自動再ログインされる)
 * 3. 圏外の記録画面のために端末に置いた、ペアの控え (名前・担当) も消す
 *
 * まだ送っていない記録があれば、先に知らせる。記録は端末に残し、同じ人がログインしたときに送る。
 */
export function SignOutButton({
  variant = 'secondary',
  size = 'md',
}: {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}) {
  const config = useRuntimeConfig();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const unsent = useOfflineEntries(useOfflineProfile()?.userId ?? null).length;

  async function handleSignOut(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await fetch('/api/auth/session', { method: 'DELETE' });
      await signOut(getFirebaseAuth(config)).catch(() => undefined);
      clearOfflineProfile(window.localStorage);
      router.replace('/login');
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const label = (
    <>
      {busy ? null : <LogoutIcon size={18} />}
      {busy ? 'ログアウト中…' : 'ログアウト'}
    </>
  );
  return (
    <form onSubmit={handleSignOut} className="contents">
      {unsent > 0 ? (
        <ConfirmButton
          variant={variant}
          size={size}
          pending={busy}
          title={`まだ送っていない記録が${unsent}件あります`}
          description="ログアウトしても記録はこの端末に残り、次にあなたがこの端末でログインすると続きから扱えます。"
          confirmLabel="ログアウト"
        >
          {label}
        </ConfirmButton>
      ) : (
        <Button type="submit" variant={variant} size={size} pending={busy}>
          {label}
        </Button>
      )}
    </form>
  );
}
