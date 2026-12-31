import 'server-only';
import type { NextRequest } from 'next/server';
import { serverEnv } from '@/lib/env';

/**
 * Route Handler の CSRF 対策: このアプリの画面から呼ばれたかを Origin ヘッダで確かめる。
 * Server Actions は Next.js が同等の検証を自動で行う。
 */
export function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  if (!origin) {
    // fetch は同一オリジンでも Origin を付けることが多いが、
    // 付かない場合は Sec-Fetch-Site で判断する
    const site = request.headers.get('sec-fetch-site');
    return site === 'same-origin' || site === 'none';
  }
  try {
    const originHost = new URL(origin).host;
    const requestHost = request.headers.get('host');
    if (requestHost && originHost === requestHost) return true;
    return originHost === new URL(serverEnv.appUrl).host;
  } catch {
    return false;
  }
}
