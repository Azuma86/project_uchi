'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { NAV_ITEMS, isActivePath } from '@/components/nav/nav-items';
import { AppMark } from '@/components/ui/app-mark';
import { AvatarPair } from '@/components/ui/avatar';
import { ButtonLink } from '@/components/ui/button';
import { PlusIcon, SwapIcon } from '@/components/ui/icons';
import { cn } from '@/lib/cn';
import { APP_NAME } from '@/lib/constants';
import type { MemberView } from '@/lib/members';

/** PC 用のサイドバー。モバイルでは Bottom Nav に切り替わる。 */
export function Sidebar({ members }: { members: MemberView[] }) {
  const pathname = usePathname();
  const self = members.find((member) => member.isSelf);
  const partner = members.find((member) => !member.isSelf);

  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-line/70 bg-surface/60 md:flex">
      <Link href="/home" className="flex items-center gap-2.5 px-5 pb-4 pt-6">
        <AppMark size={34} />
        <span className="text-lg font-extrabold tracking-tight text-ink">{APP_NAME}</span>
      </Link>

      <div className="px-4 pb-4">
        <ButtonLink href="/add" size="md" className="w-full">
          <PlusIcon size={20} strokeWidth={2.4} />
          支出を記録する
        </ButtonLink>
      </div>

      <nav aria-label="メインナビゲーション" className="flex-1 px-3">
        <ul className="flex flex-col gap-0.5">
          {NAV_ITEMS.filter((item) => !item.primary).map((item) => {
            const active = isActivePath(pathname, item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-[15px] font-semibold transition-colors',
                    active
                      ? 'bg-brand-soft text-brand-dark'
                      : 'text-ink-soft hover:bg-ink/5 hover:text-ink',
                  )}
                >
                  {item.icon}
                  <span className="flex-1">{item.label}</span>
                </Link>
              </li>
            );
          })}
          <li>
            <Link
              href="/settle"
              aria-current={isActivePath(pathname, '/settle') ? 'page' : undefined}
              className={cn(
                'flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-[15px] font-semibold transition-colors',
                isActivePath(pathname, '/settle')
                  ? 'bg-brand-soft text-brand-dark'
                  : 'text-ink-soft hover:bg-ink/5 hover:text-ink',
              )}
            >
              <SwapIcon size={24} strokeWidth={1.7} />
              <span className="flex-1">精算</span>
            </Link>
          </li>
        </ul>
      </nav>

      {self ? (
        <Link
          href="/settings"
          className="m-3 flex items-center gap-3 rounded-2xl px-3 py-3 transition-colors hover:bg-ink/5"
        >
          <AvatarPair members={partner ? [self, partner] : [self]} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-ink">{self.displayName}</p>
            <p className="truncate text-xs text-ink-faint">
              {partner ? `${partner.displayName}さんとふたりで利用中` : 'パートナーの参加待ち'}
            </p>
          </div>
        </Link>
      ) : null}
    </aside>
  );
}
