import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

/** Boxes are fractional; a rounding difference is not an overflow. */
const TOLERANCE_PX = 1;

interface ElementLayout {
  left: number;
  top: number;
  right: number;
  bottom: number;
  scrollWidth: number;
  clientWidth: number;
}

export function readLayout(locator: Locator): Promise<ElementLayout> {
  return locator.evaluate(element => {
    const { left, top, right, bottom } = element.getBoundingClientRect();
    return {
      left,
      top,
      right,
      bottom,
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth
    };
  });
}

function expectWithin(
  inner: ElementLayout,
  outer: Pick<ElementLayout, 'left' | 'top' | 'right' | 'bottom'>,
  name: string
): void {
  expect(inner.right - inner.left, `${name} has a width`).toBeGreaterThan(0);
  expect(inner.bottom - inner.top, `${name} has a height`).toBeGreaterThan(0);
  expect(inner.left, `${name} left`).toBeGreaterThanOrEqual(
    outer.left - TOLERANCE_PX
  );
  expect(inner.top, `${name} top`).toBeGreaterThanOrEqual(
    outer.top - TOLERANCE_PX
  );
  expect(inner.right, `${name} right`).toBeLessThanOrEqual(
    outer.right + TOLERANCE_PX
  );
  expect(inner.bottom, `${name} bottom`).toBeLessThanOrEqual(
    outer.bottom + TOLERANCE_PX
  );
}

/**
 * Every match lies inside `outer`. Retries: resizing the window animates the
 * sidebar column.
 */
export async function expectInside(
  inner: Locator,
  outer: Locator,
  name: string
): Promise<void> {
  await expect(async () => {
    const bounds = await readLayout(outer);
    const elements = await inner.all();
    expect(elements.length, `${name} is rendered`).toBeGreaterThan(0);
    for (const element of elements) {
      expectWithin(await readLayout(element), bounds, name);
    }
  }).toPass({ timeout: 5_000 });
}

/** The element fits the window and none of its content is wider than it. */
export async function expectFitsViewport(
  locator: Locator,
  page: Page,
  name: string
): Promise<void> {
  const size = page.viewportSize();
  if (!size) {
    throw new Error('The page has no fixed viewport');
  }
  await expect(async () => {
    const layout = await readLayout(locator);
    expectWithin(
      layout,
      { left: 0, top: 0, right: size.width, bottom: size.height },
      name
    );
    expect(
      layout.scrollWidth,
      `${name} has no horizontal overflow`
    ).toBeLessThanOrEqual(layout.clientWidth);
  }).toPass({ timeout: 5_000 });
}

/** Opacity (0 to 1) of the element's own background. */
export function readBackgroundAlpha(locator: Locator): Promise<number> {
  return locator.evaluate(element => {
    const context = document.createElement('canvas').getContext('2d');
    if (!context) {
      throw new Error('No 2D canvas to read colors with');
    }
    context.fillStyle = getComputedStyle(element).backgroundColor;
    context.fillRect(0, 0, 1, 1);
    return context.getImageData(0, 0, 1, 1).data[3] / 255;
  });
}

/**
 * WCAG contrast between the element's text color (its icons draw with
 * `currentColor`) and the background actually behind it.
 */
export function readContrast(locator: Locator): Promise<number> {
  return locator.evaluate(element => {
    const context = document
      .createElement('canvas')
      .getContext('2d', { willReadFrequently: true });
    if (!context) {
      throw new Error('No 2D canvas to read colors with');
    }
    const canvas = context;
    // Paint the backgrounds from the page up, then the color over them.
    const backgrounds: string[] = [];
    for (
      let current: Element | null = element;
      current;
      current = current.parentElement
    ) {
      backgrounds.unshift(getComputedStyle(current).backgroundColor);
    }
    function luminance(colors: ReadonlyArray<string>): number {
      for (const color of colors) {
        canvas.fillStyle = color;
        canvas.fillRect(0, 0, 1, 1);
      }
      const [red, green, blue] = Array.from(
        canvas.getImageData(0, 0, 1, 1).data,
        channel => {
          const value = channel / 255;
          return value <= 0.04045
            ? value / 12.92
            : ((value + 0.055) / 1.055) ** 2.4;
        }
      );
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    }
    const behind = luminance(['white', ...backgrounds]);
    const front = luminance([getComputedStyle(element).color]);
    return (Math.max(behind, front) + 0.05) / (Math.min(behind, front) + 0.05);
  });
}
