'use client';

import { useEffect } from 'react';
import { clearOfflineProfile } from '@/lib/offline/profile';

/**
 * 端末に置いたペアの控え (名前・担当) を消す。
 * ログイン画面とオンボーディングに置き、ログアウトしたあと・ペアを抜けたあとに残さない。
 * 送信待ちの記録は、同じ人がもう一度ログインしたときに送るので消さない。
 */
export function ForgetOfflineProfile() {
  useEffect(() => clearOfflineProfile(window.localStorage), []);
  return null;
}
