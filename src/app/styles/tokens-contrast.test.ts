import { describe, expect, it } from 'vitest';
import { HIGHLIGHT_COLOR_ORDER } from '@/features/notes';
import tokensCss from './tokens.css?raw';

/**
 * Text colors (`=={red:text}text==`) paint `--color-highlight-<color>-text`
 * on the page with no tint behind it, so each one must stay readable on the
 * note background and on surfaces in both themes (WCAG AA for body text).
 */

const MIN_CONTRAST = 4.5;

/** Custom properties of the first rule block whose selector matches. */
function tokensOf(selector: string): Map<string, string> {
  const start = tokensCss.indexOf(selector);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  const open = tokensCss.indexOf('{', start);
  const close = tokensCss.indexOf('}', open);
  const tokens = new Map<string, string>();
  for (const match of tokensCss
    .slice(open + 1, close)
    .matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    tokens.set(match[1], match[2].trim());
  }
  return tokens;
}

function channels(hex: string): [number, number, number] {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) {
    throw new Error(`Not a #rrggbb color: ${hex}`);
  }
  const value = Number.parseInt(match[1], 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map(channel => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const THEMES: ReadonlyArray<[string, string]> = [
  ['light', ':root {'],
  ['dark', ":root[data-theme='dark']"],
  [
    'system dark',
    ":root:where(:not([data-theme='light']):not([data-theme='dark']))"
  ]
];

describe('text color contrast', () => {
  it.each(THEMES)('every text color is readable in %s mode', (_, selector) => {
    const tokens = tokensOf(selector);
    for (const background of ['--color-bg', '--color-surface']) {
      const surface = tokens.get(background) ?? '';
      for (const color of HIGHLIGHT_COLOR_ORDER) {
        const text = tokens.get(`--color-highlight-${color}-text`) ?? '';
        expect(
          contrast(text, surface),
          `${color} on ${background}`
        ).toBeGreaterThanOrEqual(MIN_CONTRAST);
      }
    }
  });
});
