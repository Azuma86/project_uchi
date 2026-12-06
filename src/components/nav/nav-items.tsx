import type { ReactNode } from 'react';

/** ナビゲーションの定義。モバイルの Bottom Nav と PC の Sidebar で共有する。 */
export type NavItem = {
  href: string;
  label: string;
  icon: ReactNode;
  /** 記録ボタン。下部ナビの中央に大きく出す (一番よく使う操作なので親指の届く位置に) */
  primary?: boolean;
};

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

export const NAV_ITEMS: NavItem[] = [
  {
    href: '/home',
    label: 'ホーム',
    icon: (
      <svg viewBox="0 0 24 24" className="h-6 w-6" aria-hidden>
        <path {...stroke} d="M3 10.5 12 3l9 7.5" />
        <path {...stroke} d="M5.5 9.5V20h13V9.5" />
        <path {...stroke} d="M10 20v-5h4v5" />
      </svg>
    ),
  },
  {
    href: '/transactions',
    label: '履歴',
    icon: (
      <svg viewBox="0 0 24 24" className="h-6 w-6" aria-hidden>
        <path {...stroke} d="M6 3.5h12v17l-2.5-1.6-2.5 1.6-3-1.6L7.5 20 6 20.5z" />
        <path {...stroke} d="M9 8.5h6M9 12h6M9 15.5h3" />
      </svg>
    ),
  },
  {
    href: '/add',
    label: '記録',
    primary: true,
    icon: (
      <svg viewBox="0 0 24 24" className="h-7 w-7" aria-hidden>
        <path {...stroke} strokeWidth={2.4} d="M12 5v14M5 12h14" />
      </svg>
    ),
  },
  {
    href: '/fixed-costs',
    label: '固定費',
    icon: (
      <svg viewBox="0 0 24 24" className="h-6 w-6" aria-hidden>
        <rect {...stroke} x="3.5" y="5" width="17" height="15.5" rx="3" />
        <path {...stroke} d="M3.5 10h17M8 3.5v3M16 3.5v3" />
        <path {...stroke} d="m9 15 2 2 4-4" />
      </svg>
    ),
  },
  {
    href: '/settings',
    label: '設定',
    icon: (
      <svg viewBox="0 0 24 24" className="h-6 w-6" aria-hidden>
        <path {...stroke} d="M4 7h9.5M18.5 7H20M4 17h1.5M10.5 17H20" />
        <circle {...stroke} cx="16" cy="7" r="2.5" />
        <circle {...stroke} cx="8" cy="17" r="2.5" />
      </svg>
    ),
  },
];

/** いまの画面がそのナビ項目の中か (/transactions/abc は「履歴」の中) */
export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * 入力に集中する画面。下のナビを隠し、ヘッダーの「閉じる」「戻る」から出る。
 * (保存ボタンを画面の下に固定するので、ナビと重ならないようにする)
 */
export function isFocusRoute(pathname: string): boolean {
  return (
    pathname === '/add' ||
    pathname === '/fixed-costs/new' ||
    /^\/(transactions|fixed-costs|me)\/[^/]+\/edit$/.test(pathname)
  );
}
