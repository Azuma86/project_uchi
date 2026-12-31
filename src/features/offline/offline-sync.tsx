'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isFocusRoute } from '@/components/nav/nav-items';
import {
  dropFromDevice,
  markFirstTryDone,
  updateOnDevice,
  useOfflineEntries,
} from '@/features/offline/use-offline-store';
import { saveOfflineProfile, type OfflineProfile } from '@/lib/offline/profile';
import { sendEntry } from '@/lib/offline/send-entry';
import { Toast } from '@/components/ui/toast';

/** 送れずに残っているときに、画面を開いたままもう一度試す間隔 */
const RETRY_MS = 30_000;
const NO_QUERY_KEYS: readonly string[] = [];

/**
 * つながっているときの裏方 (画面には送り終えたお知らせだけを出す)。
 *   - 圏外の記録画面で使うペアの控えを、画面を開くたびに新しくする
 *   - 端末に預かっている記録を送る: 画面を開いたとき・電波が戻ったとき・アプリに戻ってきたとき
 *
 * iPhone はアプリを閉じている間に送れない (Background Sync が無い) ので、
 * 次にアプリを開いたときに送ることになる。
 */
export function OfflineSync({ profile }: { profile: OfflineProfile }) {
  const { userId } = profile;
  const router = useRouter();
  const pathname = usePathname();
  const waiting = useOfflineEntries(userId).filter((entry) => entry.error === null);
  const waitingCount = waiting.length;
  const latest = useRef(waiting);
  const running = useRef(false);
  const [sent, setSent] = useState<{
    count: number;
    serial: number;
    /** お知らせを出した画面。まだ出していなければ null */
    shownAt: string | null;
  } | null>(null);

  useEffect(() => {
    latest.current = waiting;
  });

  useEffect(() => {
    saveOfflineProfile(window.localStorage, profile);
  }, [profile]);

  const flush = useCallback(async () => {
    if (running.current || !navigator.onLine || latest.current.length === 0) return;
    running.current = true;
    let count = 0;
    try {
      // 1 件ずつ送る。途中で切れても、送り終えた分は端末から消えている
      for (const { id } of latest.current) {
        // 送っている途中でアプリが閉じられることもあるので、送る前に印を付ける
        const entry = updateOnDevice(id, { maybeSent: true });
        if (!entry) continue;
        const result = await sendEntry(entry);
        if (result.status === 'retry') break;
        if (result.status === 'rejected') {
          updateOnDevice(id, { error: result.message });
        } else {
          dropFromDevice(id);
          count += 1;
        }
      }
    } finally {
      running.current = false;
    }
    if (count > 0) {
      setSent((prev) => ({ count, serial: (prev?.serial ?? 0) + 1, shownAt: null }));
      // 開いている画面の合計や一覧に、送った分を入れる
      router.refresh();
    }
  }, [router]);

  useEffect(() => {
    if (waitingCount === 0) {
      markFirstTryDone();
      return;
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') void flush();
    };
    const first = window.setTimeout(() => void flush().then(markFirstTryDone));
    const timer = window.setInterval(onVisible, RETRY_MS);
    window.addEventListener('online', flush);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      window.removeEventListener('online', flush);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [waitingCount, flush]);

  // 記録や編集の画面では入力欄に重なるので、別の画面に移ってから出す。
  // 一度出したら、画面を移ったところで終わりにする (戻ったときにもう一度出さない)
  if (sent && sent.shownAt === null && !isFocusRoute(pathname)) {
    setSent({ ...sent, shownAt: pathname });
  } else if (sent && sent.shownAt !== null && sent.shownAt !== pathname) {
    setSent(null);
  }
  if (!sent || sent.shownAt === null) return null;
  return (
    <Toast
      key={sent.serial}
      queryKeys={NO_QUERY_KEYS}
      message={`圏外の記録${sent.count}件を送りました`}
      durationMs={4500}
    />
  );
}
