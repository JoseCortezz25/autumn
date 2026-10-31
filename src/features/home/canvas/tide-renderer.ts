import { CELL_HEIGHT, CELL_WIDTH, FONT_SIZE } from './ripple-renderer';
import { cellJitter } from '../model/water-glyphs';
import { mixRgb, parseColor, toCssColor } from '../model/ripple-palette';
import type { Rgb } from '../model/ripple-palette';
import {
  TIDE_GLYPHS,
  TIDE_PHASES,
  TIDE_TONES,
  phaseAmplitude,
  surfaceOffset,
  swellAmplitude,
  tideCell,
  tideOpacity,
  undercurrent,
  valueNoise,
  waterLevel
} from '../model/tide-wave';
import type { KnowledgeFragment, TideFrame } from '../model/tide-wave';

/** Theme colours (CSS custom properties) the tide is painted with. */
export interface TidePalette {
  /** Crest glyphs (`--tide-crest`, the accent). */
  crest: string;
  /** Mid-water glyphs (`--tide-swell`). */
  swell: string;
  /** Deep glyphs (`--tide-deep`, muted text). */
  deep: string;
  /** The water body that hides the content (`--tide-water`). */
  water: string;
  /** Note-title fragments drifting in the water (`--tide-knowledge`). */
  knowledge: string;
  fontFamily: string;
}

export interface TideRenderer {
  resize: (width: number, height: number, pixelRatio: number) => void;
  setPalette: (palette: TidePalette) => void;
  setFragments: (fragments: ReadonlyArray<KnowledgeFragment>) => void;
  /** Draws one frame; `isReduced` draws a plain crossfade instead. */
  draw: (frame: TideFrame, timeSeconds: number, isReduced: boolean) => void;
  clear: () => void;
}

const FALLBACK_COLOR: Rgb = { r: 128, g: 128, b: 128 };
/** Fragments show only this many cells below the surface (fully at 2×). */
const FRAGMENT_MIN_DEPTH = 3;

/** Tone colours: accent at the crest, through the swell, to muted deep. */
function toneColors(crest: Rgb, swell: Rgb, deep: Rgb): Rgb[] {
  return Array.from({ length: TIDE_TONES }, (_, tone) => {
    const t = tone / (TIDE_TONES - 1);
    return t < 0.35
      ? mixRgb(crest, swell, t / 0.35)
      : mixRgb(swell, deep, (t - 0.35) / 0.65);
  });
}

/**
 * Canvas 2D renderer for the tide: a water body below a moving surface,
 * ASCII glyphs by depth from a pre-rendered glyph × tone atlas (the same
 * grid as the Home ripple), spray above the crest, and note-title
 * fragments drifting inside the water.
 */
export function createTideRenderer(
  canvas: HTMLCanvasElement
): TideRenderer | null {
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
  let columns = 0;
  let rows = 0;
  let palette: TidePalette | null = null;
  let atlas: HTMLCanvasElement | null = null;
  let surface = new Float32Array(0);
  let mask = new Uint8Array(0);
  let fragments: ReadonlyArray<KnowledgeFragment> = [];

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
    const colors = toneColors(
      resolveColor(palette.crest),
      resolveColor(palette.swell),
      resolveColor(palette.deep)
    );
    const sheet = document.createElement('canvas');
    sheet.width = TIDE_GLYPHS.length * cellWidthPx;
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
      for (let glyph = 1; glyph < TIDE_GLYPHS.length; glyph += 1) {
        sheetContext.fillText(
          TIDE_GLYPHS[glyph],
          (glyph + 0.5) * cellWidthPx,
          (row + 0.5) * cellHeightPx
        );
      }
    });
    atlas = sheet;
  }

  function clear() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  function drawCrossfade(frame: TideFrame) {
    if (!palette) {
      return;
    }
    const alpha =
      frame.phase === TIDE_PHASES.rise
        ? frame.progress
        : frame.phase === TIDE_PHASES.recede
          ? 1 - frame.progress
          : frame.phase === TIDE_PHASES.hold
            ? 1
            : 0;
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.fillStyle = palette.water;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalAlpha = 1;
  }

  /** Grid cells covered by fragment letters this frame (0 = free). */
  function layoutFragments(timeSeconds: number) {
    mask.fill(0);
    const placed: Array<{ column: number; row: number; text: string }> = [];
    for (const fragment of fragments) {
      const x = fragment.x * width + fragment.drift * timeSeconds;
      const y =
        fragment.y * height + Math.sin(timeSeconds * 2.2 + fragment.phase) * 5;
      const column = Math.round(x / CELL_WIDTH);
      const row = Math.round(y / CELL_HEIGHT);
      if (row < 1 || row >= rows - 1) {
        continue;
      }
      placed.push({ column, row, text: fragment.text });
      // One free cell on each side keeps the words legible.
      for (let i = -1; i <= fragment.text.length; i += 1) {
        const c = column + i;
        if (c >= 0 && c < columns) {
          mask[row * columns + c] = 1;
        }
      }
    }
    return placed;
  }

  function draw(frame: TideFrame, timeSeconds: number, isReduced: boolean) {
    clear();
    if (frame.phase === TIDE_PHASES.done || !palette) {
      return;
    }
    if (isReduced) {
      drawCrossfade(frame);
      return;
    }
    if (!atlas || columns === 0) {
      return;
    }
    const opacity = tideOpacity(frame);
    const baseAmplitude = swellAmplitude(height);
    const amplitude = baseAmplitude * phaseAmplitude(frame);
    const level = waterLevel(frame, height, baseAmplitude);
    for (let column = 0; column < columns; column += 1) {
      surface[column] =
        level +
        surfaceOffset(
          (column + 0.5) * CELL_WIDTH,
          timeSeconds,
          width,
          amplitude
        );
    }

    // The water body hides the content just under the crest glyphs.
    ctx.globalAlpha = opacity;
    ctx.fillStyle = palette.water;
    ctx.beginPath();
    ctx.moveTo(0, canvas.height);
    for (let column = 0; column < columns; column += 1) {
      const top = (surface[column] + CELL_HEIGHT * 0.35) * pixelRatio;
      ctx.lineTo(column * cellWidthPx, top);
      ctx.lineTo((column + 1) * cellWidthPx, top);
    }
    ctx.lineTo(canvas.width, canvas.height);
    ctx.closePath();
    ctx.fill();

    const placed = layoutFragments(timeSeconds);
    for (let row = 0; row < rows; row += 1) {
      const centerY = (row + 0.5) * CELL_HEIGHT;
      for (let column = 0; column < columns; column += 1) {
        const depth = (centerY - surface[column]) / CELL_HEIGHT;
        if (depth < -1.7 || mask[row * columns + column] === 1) {
          continue;
        }
        // Mostly per-cell noise (no streaks along a row), slowly moving.
        const shimmer =
          0.6 * cellJitter(column + 977, row + 131) +
          0.4 *
            (0.5 +
              0.5 * valueNoise(column * 0.17 + row * 5.3 + timeSeconds * 1.3));
        const cell = tideCell(
          depth,
          cellJitter(column, row),
          shimmer,
          undercurrent(column, row, timeSeconds)
        );
        if (!cell) {
          continue;
        }
        ctx.globalAlpha = opacity * cell.alpha;
        ctx.drawImage(
          atlas,
          cell.glyph * cellWidthPx,
          cell.tone * cellHeightPx,
          cellWidthPx,
          cellHeightPx,
          column * cellWidthPx,
          row * cellHeightPx,
          cellWidthPx,
          cellHeightPx
        );
      }
    }

    if (placed.length > 0) {
      ctx.font = `${Math.round(FONT_SIZE * pixelRatio)}px ${palette.fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = palette.knowledge;
      for (const { column, row, text } of placed) {
        const centerY = (row + 0.5) * CELL_HEIGHT;
        for (let i = 0; i < text.length; i += 1) {
          const c = column + i;
          if (c < 0 || c >= columns) {
            continue;
          }
          const depth = (centerY - surface[c]) / CELL_HEIGHT;
          const reveal = (depth - FRAGMENT_MIN_DEPTH) / FRAGMENT_MIN_DEPTH;
          if (reveal <= 0) {
            continue;
          }
          ctx.globalAlpha = opacity * Math.min(1, reveal) * 0.82;
          ctx.fillText(
            text[i],
            (c + 0.5) * cellWidthPx,
            (row + 0.5) * cellHeightPx
          );
        }
      }
    }
    ctx.globalAlpha = 1;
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
      columns = Math.ceil(width / CELL_WIDTH) + 1;
      rows = Math.ceil(height / CELL_HEIGHT) + 1;
      surface = new Float32Array(columns);
      mask = new Uint8Array(columns * rows);
      if (ratioChanged || !atlas) {
        buildAtlas();
      }
    },
    setPalette(nextPalette) {
      palette = nextPalette;
      buildAtlas();
    },
    setFragments(next) {
      fragments = next;
    },
    draw,
    clear
  };
}
