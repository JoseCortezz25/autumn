import {
  LEAF_CHAR_ADVANCE,
  LEAF_CONFIG,
  REDUCED_LEAF_CONFIG,
  createLeafSimulation,
  isLeafSimulationIdle,
  leafAlpha,
  leafFrame,
  leafTilt,
  leafX,
  setLeavesActive,
  stepLeafSimulation
} from '../model/falling-leaves';
import type {
  LeafConfig,
  LeafSimulation,
  LeafTone
} from '../model/falling-leaves';

export interface LeafPalette {
  /** Colours by `LeafTone` (muted, subtle, accent, warm). */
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
 * pure simulation and draws each leaf as a rotated glyph sprite. The loop
 * runs only while there is something to draw and the window is visible.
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

  function draw() {
    clear();
    if (!palette) {
      return;
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let currentFont = '';
    for (const leaf of simulation.leaves) {
      const alpha = leafAlpha(leaf, simulation.presence, config);
      if (alpha <= 0.01) {
        continue;
      }
      const font = `${Math.round(leaf.fontSize * pixelRatio)}px ${palette.fontFamily}`;
      if (font !== currentFont) {
        ctx.font = font;
        currentFont = font;
      }
      const tilt = leafTilt(leaf, config);
      const cos = Math.cos(tilt) * pixelRatio;
      const sin = Math.sin(tilt) * pixelRatio;
      ctx.setTransform(
        cos,
        sin,
        -sin,
        cos,
        leafX(leaf) * pixelRatio,
        leaf.y * pixelRatio
      );
      ctx.globalAlpha = alpha;
      ctx.fillStyle = palette.tones[leaf.tone];
      const frame = leafFrame(leaf);
      const advance = leaf.fontSize * LEAF_CHAR_ADVANCE;
      for (let i = 0; i < frame.length; i += 1) {
        ctx.fillText(frame[i], (i - (frame.length - 1) / 2) * advance, 0);
      }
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
