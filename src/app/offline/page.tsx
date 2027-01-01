import type { Metadata } from 'next';
import { OfflineScreen } from '@/features/offline/offline-screen';

export const metadata: Metadata = { title: '圏外の記録' };

/**
 * 圏外のときに Service Worker (public/sw.js) が出す記録画面。
 *
 * ビルド時に作る静的なページで、個人の情報は含まない (ログインも要らない)。
 * 名前や担当は、端末に置いたペアの控えから読む。Cookie や Firestore を読む処理を足すと
 * 端末にログイン中の内容がキャッシュされてしまうので、ここには足さない。
 */
export const dynamic = 'force-static';

export default function OfflinePage() {
  return <OfflineScreen />;
}
