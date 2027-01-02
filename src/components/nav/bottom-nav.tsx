'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { NAV_ITEMS, isActivePath, isFocusRoute } from '@/components/nav/nav-items';
import { cn } from '@/lib/cn';

/**
 * スマートフォン用の下部ナビゲーション。
 *
 * - 親指が届く画面下部に配置する
 * - 中央の「記録」は一番よく使う操作なので、丸く大きなボタンにする
 * - いまいる画面は、アイコンの後ろの淡い色の楕円で示す (色だけに頼らず形でも分かるように)
 * - iPhone のホームインジケータと重ならないよう safe-area を確保する
 * - 入力中の画面 (記録・編集) では隠して、入力欄と保存ボタンに画面を譲る
 *
 * ナビは fixed なので、本文の最後に同じ高さの余白を入れて、最後の行が隠れないようにする。
 */
export function BottomNav() {
  const pathname = usePathname();
  if (isFocusRoute(pathname)) return null;

  return (
    <>
      <div aria-hidden className="h-[calc(76px+env(safe-area-inset-bottom))] md:hidden" />
      <nav
        aria-label="メインナビゲーション"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line/70 bg-surface/90 backdrop-blur-xl backdrop-saturate-150 md:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <ul className="mx-auto flex max-w-lg px-1">
          {NAV_ITEMS.map((item) => {
            const active = isActivePath(pathname, item.href);
            if (item.primary) {
              // 自分の記録を見ているときは、自分だけの記録として開く
              // (ふたりの記録にしてしまい、相手に見えるのを防ぐ)
              const isMine = isActivePath(pathname, '/me');
              return (
                <li key={item.href} className="flex flex-1 justify-center">
                  <Link
                    href={isMine ? '/add?scope=me' : item.href}
                    aria-label={isMine ? '自分だけの支出を記録する' : '支出を記録する'}
                    className="pressable -mt-5 flex h-[60px] w-[60px] items-center justify-center rounded-full bg-brand text-on-brand shadow-brand ring-[5px] ring-canvas active:bg-brand-dark"
                  >
                    {item.icon}
                  </Link>
                </li>
              );
            }
            return (
              <li key={item.href} className="flex-1">
                <Link
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex min-h-[60px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors',
                    active ? 'text-brand-dark' : 'text-ink-faint',
                  )}
                >
                  <span
                    className={cn(
                      'flex h-8 w-14 items-center justify-center rounded-full transition-colors duration-200',
                      active && 'bg-brand-soft text-brand',
                    )}
                  >
                    {item.icon}
                  </span>
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
