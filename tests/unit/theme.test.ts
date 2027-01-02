import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { APP_THEME_COLOR, APP_THEME_COLOR_DARK } from '@/lib/constants';
import { THEME_EVENT, THEME_SCRIPT, THEME_STORAGE_KEY } from '@/lib/theme';

/** <head> のスクリプトを、ブラウザの代わりの最小限の部品で動かす */
function run({ stored = null, systemDark = false, blocked = false }: {
  stored?: string | null;
  systemDark?: boolean;
  blocked?: boolean;
} = {}) {
  const root: Record<string, string> = {};
  const metas: Record<string, string>[] = [];
  const listeners: Record<string, (event: unknown) => void> = {};
  const media = {
    matches: systemDark,
    addEventListener: (_: string, listener: () => void) => {
      listeners.system = listener;
    },
  };
  const storage = { value: stored };
  const element = (attributes: Record<string, string>) => ({
    attributes,
    setAttribute: (name: string, value: string) => {
      attributes[name] = value;
    },
  });
  runInNewContext(THEME_SCRIPT, {
    document: {
      documentElement: element(root),
      querySelector: () => (metas[0] ? element(metas[0]) : null),
      createElement: () => element({}),
      head: { appendChild: (meta: { attributes: Record<string, string> }) => metas.push(meta.attributes) },
    },
    matchMedia: () => media,
    localStorage: {
      getItem: (key: string) => {
        if (blocked) throw new Error('SecurityError');
        return key === THEME_STORAGE_KEY ? storage.value : null;
      },
    },
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      listeners[type] = listener;
    },
  });
  return { root, metas, listeners, media, storage };
}

describe('表示テーマのスクリプト', () => {
  it('設定が無ければ端末に合わせる', () => {
    expect(run().root).toEqual({ 'data-theme': 'light', 'data-theme-preference': 'system' });
    expect(run({ systemDark: true }).root['data-theme']).toBe('dark');
  });

  it('選んだ設定は端末の設定より優先する', () => {
    expect(run({ stored: 'light', systemDark: true }).root['data-theme']).toBe('light');
    expect(run({ stored: 'dark' }).root['data-theme']).toBe('dark');
  });

  it('知らない値や、localStorage を読めない端末では端末に合わせる', () => {
    expect(run({ stored: 'sepia' }).root['data-theme-preference']).toBe('system');
    expect(run({ blocked: true, systemDark: true }).root['data-theme']).toBe('dark');
  });

  it('端末の切り替えに追従するのは、端末に合わせるときだけ', () => {
    const system = run();
    system.media.matches = true;
    system.listeners.system!({});
    expect(system.root['data-theme']).toBe('dark');

    const light = run({ stored: 'light' });
    light.media.matches = true;
    light.listeners.system!({});
    expect(light.root['data-theme']).toBe('light');
  });

  it('設定画面や別のタブで変えたら、その場で変わる', () => {
    const page = run();
    page.listeners[THEME_EVENT]!({ detail: 'dark' });
    expect(page.root).toEqual({ 'data-theme': 'dark', 'data-theme-preference': 'dark' });

    page.storage.value = 'light';
    page.listeners.storage!({ key: 'other' });
    expect(page.root['data-theme']).toBe('dark');
    page.listeners.storage!({ key: THEME_STORAGE_KEY });
    expect(page.root['data-theme']).toBe('light');
  });

  it('theme-color は 1 つだけ作って書き換える', () => {
    const page = run();
    expect(page.metas).toEqual([{ name: 'theme-color', content: APP_THEME_COLOR }]);
    page.listeners[THEME_EVENT]!({ detail: 'dark' });
    expect(page.metas).toEqual([{ name: 'theme-color', content: APP_THEME_COLOR_DARK }]);
  });
});
