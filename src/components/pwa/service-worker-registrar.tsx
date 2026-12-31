'use client';

import { useEffect } from 'react';

/**
 * Service Worker の登録。
 *
 * PWA として「ホーム画面に追加」できる条件のひとつが
 * 「fetch イベントを持つ Service Worker が登録されていること」。
 *
 * 画面を開くたびに、圏外の記録画面 (/offline) の控えを新しくするよう頼む。
 * デプロイで JS が入れ替わっても、端末の控えが古いままにならないようにするため (public/sw.js)。
 */
export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!('serviceWorker' in navigator)) return;
    if (process.env.NODE_ENV !== 'production') return;

    const register = () => {
      navigator.serviceWorker
        .register('/sw.js')
        .then(() => navigator.serviceWorker.ready)
        .then((registration) => registration.active?.postMessage({ type: 'refresh-offline' }))
        .catch(() => {
          // 登録に失敗してもアプリは通常どおり動く
        });
    };

    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
  }, []);

  return null;
}
