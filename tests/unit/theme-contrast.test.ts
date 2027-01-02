import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_BRAND_COLOR, APP_THEME_COLOR, APP_THEME_COLOR_DARK } from '@/lib/constants';

/**
 * 文字と背景の組み合わせが、ライトでもブラックでも 4.5:1 以上 (WCAG AA) あること。
 * 色を 1 つ変えたときに、もう片方のテーマや別の面の上で読めなくなるのを防ぐ。
 */
const css = readFileSync('src/app/globals.css', 'utf8');
const colorsIn = (start: string) => {
  const from = css.indexOf(start);
  const block = css.slice(from, css.indexOf('\n}', from));
  return Object.fromEntries(
    [...block.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6})/g)].map((match) => [match[1]!, match[2]!]),
  );
};
const light = colorsIn('@theme {');
const dark = colorsIn(":root[data-theme='dark'] {");

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high! + 0.05) / (low! + 0.05);
}

const FACES = ['canvas', 'surface', 'surface-raised', 'surface-muted'];
const PAIRS: [text: string, face: string][] = [
  ...['ink', 'ink-soft', 'ink-faint'].flatMap((text) => FACES.map((face): [string, string] => [text, face])),
  ...['brand', 'accent', 'warn', 'danger'].map((text): [string, string] => [text, 'surface']),
  ['ink', 'selected'],
  ['on-ink', 'ink'],
  ['brand-on-ink', 'ink'],
  ['on-brand', 'brand'],
  ['on-brand', 'brand-dark'],
  ['on-accent', 'accent'],
  ['on-danger', 'danger'],
  ['brand-dark', 'brand-soft'],
  ['accent', 'accent-soft'],
  ['warn', 'warn-soft'],
  ['danger', 'danger-soft'],
  ['info', 'info-soft'],
  ['coral-dark', 'coral-soft'],
  ...Object.keys(light)
    .filter((name) => /^cat-\w+$/.test(name))
    .flatMap((name): [string, string][] => [
      [`${name}-ink`, name],
      [`${name}-ink`, 'surface'],
    ]),
];

describe.each([
  ['ライト', light],
  ['ブラック', dark],
])('%sの配色', (_, colors) => {
  it.each(PAIRS)('%s は %s の上で読める', (text, face) => {
    expect(contrast(colors[text]!, colors[face]!)).toBeGreaterThanOrEqual(4.5);
  });

  // 文字ではなくアイコンだけに使う組み合わせ
  it('brand のアイコンは brand-soft の上で見分けられる', () => {
    expect(contrast(colors.brand!, colors['brand-soft']!)).toBeGreaterThanOrEqual(3);
  });
});

it('ブラックは、ライトにあるすべての色を持つ', () => {
  expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
});

it('ブラウザの枠の色は画面の背景とそろえる', () => {
  expect(light.canvas).toBe(APP_THEME_COLOR);
  expect(dark.canvas).toBe(APP_THEME_COLOR_DARK);
  expect(light.brand).toBe(APP_BRAND_COLOR);
});
