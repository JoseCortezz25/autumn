import {
  LEAF_CHAR_ADVANCE,
  LEAF_CONFIG,
  LEAF_LINE_ADVANCE,
  REDUCED_LEAF_CONFIG,
  createLeafSimulation,
  isLeafSimulationIdle,
  leafAlpha,
  leafFrame,
  leafGlyphWeight,
  leafRadius,
  leafTilt,
  leafX,
  setLeavesActive,
  stepLeafSimulation
} from '../model/falling-leaves';
import type {
  Leaf,
  LeafConfig,
  LeafSimulation,
  LeafTone
} from '../model/falling-leaves';

export interface LeafPalette {
  /** Colours by `LeafTone` (muted, subtle, accent, warm, rust). */
  tones: Readonly<Record<LeafTone, string>>;
  fontFamily: string;
}

export interface LeavesRenderer {
  resize: (width: number, height: number, pixelRatio: number) => void;
  setPalette: (palette: LeafPalette) => void;
  setActive: (isActive: boolean) => void;
  setReducedMotion: (isReduced: boolean) => void;
  /** Hidden window: stop the loop without losing the leaves. */
  setPaused: (isPaused: boolean) => void;
  destroy: () => void;
}

/**
 * Canvas 2D renderer for the falling leaves: one rAF loop that steps the
 * pure simulation and draws each leaf as a rotated multi-line glyph sprite.
 * The loop runs only while there is something to draw and the window is
 * visible; after turning off it stops once the last leaf has fallen out.
 */
export function createLeavesRenderer(
  canvas: HTMLCanvasElement
): LeavesRenderer | null {
  const context = canvas.getContext('2d');
  if (!context) {
    return null;
  }
  const ctx = context;
  let width = 0;
  let height = 0;
  let pixelRatio = 1;
  let palette: LeafPalette | null = null;
  let config: LeafConfig = LEAF_CONFIG;
  let simulation: LeafSimulation = createLeafSimulation();
  let frameId: number | null = null;
  let lastMs: number | null = null;
  let isPaused = false;

  function clear() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  // Each leaf is drawn opaque here, then composited with its alpha.
  const scratch = canvas.ownerDocument.createElement('canvas');
  const scratchContext = scratch.getContext('2d');

  /** Draws one leaf, rotated, centred in `target` (a square `size` px). */
  function drawLeafSprite(
    target: CanvasRenderingContext2D,
    leaf: Leaf,
    size: number,
    fontFamily: string
  ) {
    const tilt = leafTilt(leaf, config);
    const cos = Math.cos(tilt) * pixelRatio;
    const sin = Math.sin(tilt) * pixelRatio;
    target.setTransform(cos, sin, -sin, cos, size / 2, size / 2);
    const rows = leafFrame(leaf);
    const columns = Math.max(...rows.map(row => row.length));
    const advance = leaf.fontSize * LEAF_CHAR_ADVANCE;
    const lineAdvance = leaf.fontSize * LEAF_LINE_ADVANCE;
    const fontSize = Math.round(leaf.fontSize * 100) / 100;
    let currentWeight = 0;
    rows.forEach((row, rowIndex) => {
      const y = (rowIndex - (rows.length - 1) / 2) * lineAdvance;
      for (let column = 0; column < row.length; column += 1) {
        const glyph = row[column];
        if (glyph === ' ') {
          continue;
        }
        const weight = leafGlyphWeight(glyph);
        if (weight !== currentWeight) {
          target.font = `${weight} ${fontSize}px ${fontFamily}`;
          currentWeight = weight;
        }
        target.fillText(glyph, (column - (columns - 1) / 2) * advance, y);
      }
    });
  }

  function draw() {
    clear();
    if (!palette || !scratchContext) {
      return;
    }
    const sprite = scratchContext;
    sprite.textAlign = 'center';
    sprite.textBaseline = 'middle';
    for (const leaf of simulation.leaves) {
      const alpha = leafAlpha(leaf, config);
      if (alpha <= 0.01) {
        continue;
      }
      // Whole device pixels keep the strokes crisp on HiDPI screens.
      const size = Math.ceil(leafRadius(leaf.fontSize) * 2 * pixelRatio);
      if (scratch.width < size || scratch.height < size) {
        scratch.width = Math.max(scratch.width, size);
        scratch.height = Math.max(scratch.height, size);
        sprite.textAlign = 'center';
        sprite.textBaseline = 'middle';
      }
      sprite.setTransform(1, 0, 0, 1, 0, 0);
      sprite.clearRect(0, 0, size, size);
      sprite.fillStyle = palette.tones[leaf.tone];
      drawLeafSprite(sprite, leaf, size, palette.fontFamily);
      ctx.globalAlpha = alpha;
      ctx.drawImage(
        scratch,
        0,
        0,
        size,
        size,
        Math.round(leafX(leaf) * pixelRatio - size / 2),
        Math.round(leaf.y * pixelRatio - size / 2),
        size,
        size
      );
    }
    ctx.globalAlpha = 1;
  }

  function stop() {
    if (frameId !== null) {
      cancelAnimationFrame(frameId);
      frameId = null;
    }
    lastMs = null;
  }

  function frame(now: number) {
    frameId = null;
    const dt = lastMs === null ? 1 / 60 : (now - lastMs) / 1000;
    lastMs = now;
    simulation = stepLeafSimulation(simulation, dt, { width, height }, config);
    if (isLeafSimulationIdle(simulation)) {
      simulation = createLeafSimulation();
      clear();
      stop();
      return;
    }
    draw();
    frameId = requestAnimationFrame(frame);
  }

  function ensureRunning() {
    if (frameId === null && !isPaused && !isLeafSimulationIdle(simulation)) {
      frameId = requestAnimationFrame(frame);
    }
  }

  return {
    resize(nextWidth, nextHeight, nextRatio) {
      width = Math.max(0, nextWidth);
      height = Math.max(0, nextHeight);
      pixelRatio = nextRatio > 0 ? nextRatio : 1;
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      if (frameId === null) {
        draw();
      }
    },
    setPalette(nextPalette) {
      palette = nextPalette;
    },
    setActive(isActive) {
      simulation = setLeavesActive(simulation, isActive, config);
      ensureRunning();
    },
    setReducedMotion(isReduced) {
      config = isReduced ? REDUCED_LEAF_CONFIG : LEAF_CONFIG;
    },
    setPaused(nextPaused) {
      isPaused = nextPaused;
      if (isPaused) {
        stop();
      } else {
        ensureRunning();
      }
    },
    destroy() {
      stop();
      clear();
    }
  };
}
