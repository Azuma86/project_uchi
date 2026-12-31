'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { PendingEntries } from '@/features/offline/pending-entries';
import { useOfflineProfile } from '@/features/offline/use-offline-store';
import { QuickEntry } from '@/features/transactions/quick-entry';
import { todayJstDayKey } from '@/lib/datetime';
import { Button } from '@/components/ui/button';
import { Card, EmptyState, PageMain } from '@/components/ui/card';
import { AlertIcon } from '@/components/ui/icons';

/** つながったか確かめる時間 */
const PROBE_TIMEOUT_MS = 5_000;

/** 電波の表示 (navigator.onLine) は当てにならないので、サーバーから返事が来るかで確かめる */
async function isReachable(): Promise<boolean> {
  try {
    const response = await fetch('/api/health', {
      cache: 'no-store',
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * つながっていたら、アプリに戻って預かっている記録を送る。
 *
 * iPhone は裏に回したアプリを閉じずに残すので、圏外の画面のまま、つながった場所で開き直すことがある。
 * 入力の途中では移らない (打った金額が消えるため)。
 */
function useReturnWhenConnected(editing: React.RefObject<boolean>) {
  useEffect(() => {
    let probing = false;
    async function tryReturn() {
      if (probing || editing.current || !navigator.onLine) return;
      if (document.visibilityState !== 'visible') return;
      probing = true;
      const reachable = await isReachable();
      probing = false;
      if (reachable && !editing.current) openApp();
    }

    // 画面を開けなくてここへ来た直後 (Service Worker が印を付ける) は、行き来を繰り返さないよう試さない
    const url = new URL(window.location.href);
    if (url.searchParams.has('fallback')) window.history.replaceState(null, '', url.pathname);
    else void tryReturn();

    window.addEventListener('online', tryReturn);
    document.addEventListener('visibilitychange', tryReturn);
    return () => {
      window.removeEventListener('online', tryReturn);
      document.removeEventListener('visibilitychange', tryReturn);
    };
  }, [editing]);
}

/** アプリの入口から開き直す (Service Worker がもう一度ネットワークを試す) */
function openApp() {
  // router.push だとページを読み直さないので、Service Worker を通らず、控えの画面のまま失敗する
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign('/');
}

/**
 * 圏外の記録画面。
 * 見られるのは、これから入れる記録と、まだ送っていない記録だけ。
 * 履歴や合計は、古い残高を見せないように圏外では出さない。
 */
export function OfflineScreen() {
  const editing = useRef(false);
  const onEditingChange = useCallback((next: boolean) => {
    editing.current = next;
  }, []);
  useReturnWhenConnected(editing);
  const profile = useOfflineProfile();
  const [retry, setRetry] = useState<'idle' | 'checking' | 'failed'>('idle');

  /** 先につながるか確かめる。いきなり開き直すと、つながらないときに入力の途中の内容が消える */
  async function reconnect() {
    setRetry('checking');
    if (await isReachable()) openApp();
    else setRetry('failed');
  }

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b border-line/70 bg-canvas/80 backdrop-blur-xl backdrop-saturate-150">
        <div className="mx-auto flex h-14 w-full max-w-xl items-center gap-2 px-4">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[17px] font-bold leading-tight tracking-tight text-ink">
              {profile ? '圏外で記録' : 'オフライン'}
            </h1>
            <p role="status" className="truncate text-xs text-ink-faint">
              {retry === 'failed'
                ? 'まだつながりません'
                : profile
                  ? '端末に預かり、つながったら送ります'
                  : null}
            </p>
          </div>
          <Button
            type="button"
            variant="soft"
            size="sm"
            pending={retry === 'checking'}
            onClick={reconnect}
          >
            つなぎ直す
          </Button>
        </div>
      </header>

      {profile === undefined ? null : profile === null ? (
        <PageMain size="narrow">
          <Card>
            <EmptyState
              icon={<AlertIcon size={28} />}
              title="インターネットにつながっていません"
              description="一度つながった状態でアプリを開くと、次からは圏外でも記録できます"
            />
          </Card>
        </PageMain>
      ) : (
        <PageMain size="narrow" flushBottom>
          <div className="flex flex-col gap-3">
            <QuickEntry
              familyId={profile.familyId}
              userId={profile.userId}
              members={profile.members}
              rules={profile.rules}
              visibleCategoryIds={profile.visibleCategoryIds}
              todayKey={todayJstDayKey()}
              initial={{
                amount: null,
                categoryId: null,
                paidBy: profile.userId,
                date: todayJstDayKey(),
                memo: '',
                burdenMode: 'rule',
                receiptStoragePath: null,
                receiptUrl: null,
              }}
              offline
              onEditingChange={onEditingChange}
            />
            <div className="pb-8">
              <PendingEntries userId={profile.userId} />
            </div>
          </div>
        </PageMain>
      )}
    </div>
  );
}
