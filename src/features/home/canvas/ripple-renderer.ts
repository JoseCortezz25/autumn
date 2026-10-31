import {
  WATER_CONFIG,
  clearWaterField,
  createWaterField,
  isFieldIdle,
  stepWaterField,
  stepsForElapsed
} from '../model/water-field';
import type { WaterField } from '../model/water-field';
import { applyDrop, createDrop, pickDropKind } from '../model/water-drops';
import type { DropKind, RandomSource } from '../model/water-drops';
import {
  GLYPH_RAMP,
  WATER_GLYPH_CONFIG,
  cellJitter,
  colorRow,
  driftIndex,
  glyphIndex,
  heightIntensity,
  refractionOffset
} from '../model/water-glyphs';
import {
  buildRippleColors,
  parseColor,
  toCssColor
} from '../model/ripple-palette';
import type { Rgb, RipplePalette } from '../model/ripple-palette';

/**
 * ASCII cell pitch and glyph size (CSS px); one simulation cell each. The
 * Home → New note tide uses the same grid so both read as one surface.
 */
export const CELL_WIDTH = 9;
export const CELL_HEIGHT = 15;
const CELL_ASPECT = CELL_HEIGHT / CELL_WIDTH;
export const FONT_SIZE = 12;
const FALLBACK_COLOR: Rgb = { r: 128, g: 128, b: 128 };
/** |height| below which a cell cannot reach the visible intensity. */
const MIN_VISIBLE_HEIGHT =
  WATER_GLYPH_CONFIG.minVisibleIntensity ** 2 * WATER_GLYPH_CONFIG.fullHeight;

export interface RippleRenderer {
  resize: (width: number, height: number, pixelRatio: number) => void;
  setPalette: (palette: RipplePalette) => void;
  /** Drops a figure at (x, y) in CSS pixels relative to the canvas. */
  spawn: (x: number, y: number) => void;
  /** Stills the water and stops the loop (e.g. when the page hides). */
  clear: () => void;
  destroy: () => void;
}

interface LastDrop {
  x: number;
  y: number;
  reach: number;
}

/**
 * Canvas 2D renderer for the ASCII water surface. A wave-equation height
 * field runs at a fixed 60 Hz (accumulator, capped steps per frame); each
 * frame draws the non-still cells from a pre-rendered glyph × colour atlas.
 * The loop stops as soon as the field is still: idle costs nothing.
 */
export function createRippleRenderer(
  canvas: HTMLCanvasElement,
  random: RandomSource = Math.random
): RippleRenderer | null {
  const context = canvas.getContext('2d');
  if (!context) {
    return null;
  }
  const ctx = context;

  let width = 0;
  let height = 0;
  let pixelRatio = 1;
  let cellWidthPx = CELL_WIDTH;
  let cellHeightPx = CELL_HEIGHT;
  let field: WaterField = createWaterField(0, 0, CELL_ASPECT);
  let jitter = new Float32Array(0);
  let palette: RipplePalette | null = null;
  let atlas: HTMLCanvasElement | null = null;
  let frameId: number | null = null;
  let lastFrameMs: number | null = null;
  let carriedMs = 0;
  let peak = 0;
  let lastDrop: LastDrop | null = null;
  let previousKind: DropKind | null = null;

  function resolveColor(value: string): Rgb {
    ctx.fillStyle = '#000000';
    ctx.fillStyle = value || '#000000';
    return parseColor(String(ctx.fillStyle)) ?? FALLBACK_COLOR;
  }

  function buildAtlas() {
    if (!palette) {
      atlas = null;
      return;
    }
    const colors = buildRippleColors(
      resolveColor(palette.front),
      resolveColor(palette.drift),
      resolveColor(palette.trail),
      resolveColor(palette.trough)
    );
    const sheet = document.createElement('canvas');
    sheet.width = GLYPH_RAMP.length * cellWidthPx;
    sheet.height = colors.length * cellHeightPx;
    const sheetContext = sheet.getContext('2d');
    if (!sheetContext) {
      atlas = null;
      return;
    }
    sheetContext.font = `${Math.round(FONT_SIZE * pixelRatio)}px ${palette.fontFamily}`;
    sheetContext.textAlign = 'center';
    sheetContext.textBaseline = 'middle';
    colors.forEach((color, row) => {
      sheetContext.fillStyle = toCssColor(color);
      for (let glyph = 1; glyph < GLYPH_RAMP.length; glyph += 1) {
        sheetContext.fillText(
          GLYPH_RAMP[glyph],
          (glyph + 0.5) * cellWidthPx,
          (row + 0.5) * cellHeightPx
        );
      }
    });
    atlas = sheet;
  }

  function rebuildField() {
    const columns = Math.ceil(width / CELL_WIDTH) + 1;
    const rows = Math.ceil(height / CELL_HEIGHT) + 1;
    if (columns === field.columns && rows === field.rows) {
      return;
    }
    field = createWaterField(columns, rows, CELL_ASPECT);
    jitter = new Float32Array(columns * rows);
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        jitter[row * columns + column] = cellJitter(column, row);
      }
    }
    peak = 0;
  }

  function clearCanvas() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  function stop() {
    if (frameId !== null) {
      cancelAnimationFrame(frameId);
      frameId = null;
    }
    lastFrameMs = null;
    carriedMs = 0;
  }

  function start() {
    if (frameId === null) {
      frameId = requestAnimationFrame(frame);
    }
  }

  function draw() {
    clearCanvas();
    if (!atlas) {
      return;
    }
    const { columns, rows, current } = field;
    const drop = lastDrop;
    for (let row = 1; row < rows - 1; row += 1) {
      const rowOffset = row * columns;
      const centerY = (row + 0.5) * CELL_HEIGHT;
      for (let column = 1; column < columns - 1; column += 1) {
        const index = rowOffset + column;
        const value = current[index];
        if (value < MIN_VISIBLE_HEIGHT && value > -MIN_VISIBLE_HEIGHT) {
          continue;
        }
        const intensity = heightIntensity(value);
        const centerX = (column + 0.5) * CELL_WIDTH;
        const drift = drop
          ? driftIndex(
              Math.hypot(centerX - drop.x, centerY - drop.y),
              drop.reach
            )
          : 0;
        const offsetX = refractionOffset(
          current[index + 1] - current[index - 1]
        );
        const offsetY = refractionOffset(
          current[index + columns] - current[index - columns]
        );
        ctx.globalAlpha = intensity > 0.85 ? 1 : intensity / 0.85;
        ctx.drawImage(
          atlas,
          glyphIndex(intensity, jitter[index]) * cellWidthPx,
          colorRow(value, intensity, drift) * cellHeightPx,
          cellWidthPx,
          cellHeightPx,
          Math.round((column * CELL_WIDTH + offsetX) * pixelRatio),
          Math.round((row * CELL_HEIGHT + offsetY) * pixelRatio),
          cellWidthPx,
          cellHeightPx
        );
      }
    }
  }

  function frame(now: number) {
    frameId = null;
    const elapsed =
      lastFrameMs === null ? 1000 / WATER_CONFIG.stepHz : now - lastFrameMs;
    lastFrameMs = now;
    const due = stepsForElapsed(elapsed, carriedMs);
    carriedMs = due.carriedMs;
    for (let step = 0; step < due.steps; step += 1) {
      peak = stepWaterField(field);
    }
    if (isFieldIdle(peak)) {
      clearWaterField(field);
      clearCanvas();
      stop();
      return;
    }
    draw();
    frameId = requestAnimationFrame(frame);
  }

  return {
    resize(nextWidth, nextHeight, nextRatio) {
      const ratio = nextRatio > 0 ? nextRatio : 1;
      const ratioChanged = ratio !== pixelRatio;
      width = Math.max(0, nextWidth);
      height = Math.max(0, nextHeight);
      pixelRatio = ratio;
      cellWidthPx = Math.max(1, Math.round(CELL_WIDTH * pixelRatio));
      cellHeightPx = Math.max(1, Math.round(CELL_HEIGHT * pixelRatio));
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      rebuildField();
      if (ratioChanged || !atlas) {
        buildAtlas();
      }
      if (frameId === null && peak > 0) {
        start();
      }
    },
    setPalette(nextPalette) {
      palette = nextPalette;
      buildAtlas();
    },
    spawn(x, y) {
      if (field.columns < 3 || field.rows < 3) {
        return;
      }
      const kind = pickDropKind(previousKind, random);
      previousKind = kind;
      applyDrop(
        field,
        x / CELL_WIDTH - 0.5,
        y / CELL_HEIGHT - 0.5,
        createDrop(kind, random),
        CELL_ASPECT
      );
      const dx = Math.max(x, width - x);
      const dy = Math.max(y, height - y);
      lastDrop = { x, y, reach: Math.hypot(dx, dy) };
      peak = Math.max(peak, 1);
      start();
    },
    clear() {
      stop();
      clearWaterField(field);
      peak = 0;
      clearCanvas();
    },
    destroy() {
      stop();
      atlas = null;
    }
  };
}
