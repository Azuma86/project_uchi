import type { OfflineEntry } from '@/lib/offline/outbox';

/**
 * 記録を 1 件送った結果 (src/app/api/entries/route.ts)。
 *
 *   saved    … 記録した (前に届いていた分も含む)
 *   rejected … 内容に問題がある。送り直しても通らないので、理由を見せる
 *   retry    … いまは送れない (通信できない・未ログイン・サーバーの不調)。次の機会に送る
 */
export type EntryResult =
  | { status: 'saved'; id: string }
  | { status: 'rejected'; message: string }
  | { status: 'retry' };

/** 返事を待つ時間。Cloud Run の起動待ち (数秒) では切れず、弱い電波で待たせすぎない長さ */
const SEND_TIMEOUT_MS = 12_000;

/** 例外は投げない。返事を受け取れなければ retry (届いていることもある) */
export async function sendEntry(entry: OfflineEntry): Promise<EntryResult> {
  try {
    const response = await fetch('/api/entries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    const result = (await response.json()) as Partial<EntryResult> | null;
    if (result?.status === 'saved' || result?.status === 'rejected') return result as EntryResult;
  } catch {
    // 通信できない・時間切れ・途中のサーバーが返した JSON でない返事
  }
  return { status: 'retry' };
}
