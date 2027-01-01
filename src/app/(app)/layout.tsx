import { Suspense } from 'react';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { toMemberViews } from '@/lib/members';
import { BottomNav } from '@/components/nav/bottom-nav';
import { Sidebar } from '@/components/nav/sidebar';
import { OfflineSync } from '@/features/offline/offline-sync';
import { FlashToast } from '@/components/ui/flash-toast';
import { SessionProvider } from '@/components/providers/session-provider';
import { RuntimeConfigProvider } from '@/components/providers/firebase-provider';
import { getPublicRuntimeConfig } from '@/lib/firebase/client-config';

/**
 * ログイン済みユーザー向けの共通レイアウト。
 *
 * ここで requireSession() を呼ぶことで、配下のすべてのページが
 * 「ログイン済み かつ ペアに所属している」ことを保証できる。
 * 個々のページで認証チェックを書き忘れる事故を防ぐ。
 *
 * ペアの情報 (getHousehold) は React の cache() で 1 リクエスト内で共有されるので、
 * ページ側で同じものを読んでも Firestore の read は増えない。
 */
export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const household = await getHousehold(session.familyId);
  const members = toMemberViews(household.members, session.userId);

  return (
    <RuntimeConfigProvider config={getPublicRuntimeConfig()}>
      <SessionProvider session={session}>
        <div className="flex min-h-dvh">
          <Sidebar members={members} />
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex-1">{children}</div>
            {/* 下のナビ (スマホ)。本文の下に、ナビと同じ高さの余白も入れる */}
            <BottomNav />
          </div>
        </div>
        <OfflineSync
          profile={{
            userId: session.userId,
            familyId: session.familyId,
            members,
            rules: household.rules,
            visibleCategoryIds: household.visibleCategoryIds,
          }}
        />
        {/* 保存・削除のあとのお知らせ (?done=...)。useSearchParams を使うので Suspense で包む */}
        <Suspense fallback={null}>
          <FlashToast />
        </Suspense>
      </SessionProvider>
    </RuntimeConfigProvider>
  );
}
