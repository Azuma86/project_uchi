import Link from 'next/link';
import type { ReactNode } from 'react';
import { Avatar } from '@/components/ui/avatar';
import { AppMark } from '@/components/ui/app-mark';
import { IconLink } from '@/components/ui/button';
import { ChevronLeftIcon, CloseIcon } from '@/components/ui/icons';
import { cn } from '@/lib/cn';
import { APP_NAME } from '@/lib/constants';
import type { SessionContext } from '@/lib/types';

/**
 * 画面上部のヘッダー。
 *
 * - 一覧の画面: 左にアプリのマーク (スマホ)、右に自分のアバター (設定へ)
 * - 下の階層の画面 (backHref): 左に「戻る」。どこから来たか迷わないように必ず付ける
 * - 入力の画面 (closeHref): 右に「閉じる」。下のナビは隠れるので、ここが唯一の出口になる
 * 背景は半透明にして、スクロールした内容がうっすら透けるようにする。
 */
export function AppHeader({
  session,
  title,
  backHref,
  closeHref,
  action,
  size = 'wide',
  showAccount = true,
}: {
  session: SessionContext;
  title?: string;
  backHref?: string;
  closeHref?: string;
  action?: ReactNode;
  /** 本文の幅 (PageMain の size) とそろえる */
  size?: 'wide' | 'narrow';
  /** 右上のアバター (設定へのリンク)。設定画面そのものでは出さない */
  showAccount?: boolean;
}) {
  const isTopLevel = !backHref && !closeHref;
  return (
    <header className="sticky top-0 z-20 border-b border-line/70 bg-canvas/80 backdrop-blur-xl backdrop-saturate-150">
      <div
        className={cn(
          'mx-auto flex h-14 w-full items-center gap-1 px-2 md:px-4',
          size === 'narrow' ? 'max-w-xl' : 'max-w-3xl',
        )}
      >
        {backHref ? (
          <IconLink href={backHref} label="戻る" className="-ml-1">
            <ChevronLeftIcon size={24} />
          </IconLink>
        ) : isTopLevel ? (
          <span className="flex h-11 w-11 items-center justify-center md:hidden">
            <AppMark size={30} />
          </span>
        ) : (
          <span className="w-2" />
        )}
        <h1
          className={cn(
            'min-w-0 flex-1 truncate text-[17px] font-bold tracking-tight text-ink',
            closeHref && 'pl-2',
          )}
        >
          {title ?? (
            <>
              {/* ホーム: スマホではアプリ名 (マークと並べて)、PC ではサイドバーに名前があるので画面名 */}
              <span className="md:hidden">{APP_NAME}</span>
              <span className="hidden md:inline">ホーム</span>
            </>
          )}
        </h1>
        {action}
        {closeHref ? (
          <IconLink href={closeHref} label="閉じる">
            <CloseIcon size={22} />
          </IconLink>
        ) : isTopLevel && showAccount ? (
          <Link
            href="/settings"
            aria-label="設定"
            className="flex h-11 w-11 items-center justify-center rounded-full md:hidden"
          >
            <Avatar displayName={session.displayName} photoUrl={session.photoUrl} size="sm" />
          </Link>
        ) : null}
      </div>
    </header>
  );
}
