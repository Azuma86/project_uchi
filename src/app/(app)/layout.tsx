import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { BottomNav } from '@/components/nav/bottom-nav';
import { Sidebar } from '@/components/nav/sidebar';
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
  const self = household.members.find((member) => member.userId === session.userId);
  const partner = household.members.find((member) => member.userId !== session.userId);

  return (
    <RuntimeConfigProvider config={getPublicRuntimeConfig()}>
      <SessionProvider session={session}>
        <div className="flex min-h-dvh">
          <Sidebar
            session={session}
            color={self?.color ?? null}
            partnerName={partner?.displayName ?? null}
          />
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex-1 pb-[calc(72px+env(safe-area-inset-bottom))] md:pb-0">
              {children}
            </div>
          </div>
        </div>
        <BottomNav />
      </SessionProvider>
    </RuntimeConfigProvider>
  );
}
