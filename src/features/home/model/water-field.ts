/**
 * 2D wave-equation height field (the classic two-buffer water ripple):
 *
 *   next = (2·h − prev + a·(left + right − 2h) + b·(up + down − 2h)) · damping
 *
 * With a = b = 0.5 this is the textbook `next = (sum of 4 neighbours) / 2 −
 * prev`. Cells are not square (they match the ASCII grid), so the vertical
 * coupling `b` is scaled by (cellWidth / cellHeight)² to keep waves circular
 * in screen space. A sponge border absorbs most of the energy that reaches
 * the edges, so reflections stay soft.
 */

export const WATER_CONFIG = {
  /** Fixed simulation rate, decoupled from the display refresh rate. */
  stepHz: 60,
  /** Most steps simulated in one frame (after a stall, time is dropped). */
  maxStepsPerFrame: 4,
  /** Horizontal coupling a = (c·dt/dx)²; speed ≈ √a cells per step. */
  coupling: 0.2,
  /** Per-step energy kept (0.978⁶⁰ ≈ 26 % of the amplitude per second). */
  damping: 0.978,
  /** Sponge border width (cells) and the extra damping at the very edge. */
  spongeCells: 6,
  spongeDamping: 0.82,
  /** Below this peak |height| the field is considered still. */
  idleThreshold: 0.004
} as const;

export interface WaterField {
  columns: number;
  rows: number;
  /** Horizontal and vertical coupling coefficients. */
  a: number;
  b: number;
  current: Float32Array;
  previous: Float32Array;
  /** Per-cell damping (lower inside the sponge border). */
  damping: Float32Array;
}

function spongeFactor(distanceToEdge: number): number {
  const { spongeCells, spongeDamping } = WATER_CONFIG;
  if (distanceToEdge >= spongeCells) {
    return 1;
  }
  const t = distanceToEdge / spongeCells;
  return spongeDamping + (1 - spongeDamping) * t * t;
}

/**
 * `cellAspect` is cellHeight / cellWidth (e.g. 15 / 9). Coupling is capped
 * so a + b stays within the CFL stability bound.
 */
export function createWaterField(
  columns: number,
  rows: number,
  cellAspect = 1,
  coupling: number = WATER_CONFIG.coupling
): WaterField {
  const cells = Math.max(0, columns * rows);
  const a = Math.min(coupling, 0.5);
  const b = a / (cellAspect * cellAspect);
  const damping = new Float32Array(cells);
  for (let row = 0; row < rows; row += 1) {
    const rowEdge = Math.min(row, rows - 1 - row);
    for (let column = 0; column < columns; column += 1) {
      const edge = Math.min(rowEdge, column, columns - 1 - column);
      damping[row * columns + column] =
        WATER_CONFIG.damping * spongeFactor(edge);
    }
  }
  return {
    columns,
    rows,
    a,
    b,
    current: new Float32Array(cells),
    previous: new Float32Array(cells),
    damping
  };
}

/**
 * Advances one step in place and returns the peak |height| afterwards.
 * Border cells are pinned to 0 (inside the sponge, so they barely reflect).
 */
export function stepWaterField(field: WaterField): number {
  const { columns, rows, a, b, current, previous, damping } = field;
  let peak = 0;
  for (let row = 1; row < rows - 1; row += 1) {
    const rowOffset = row * columns;
    for (let column = 1; column < columns - 1; column += 1) {
      const index = rowOffset + column;
      const height = current[index];
      const next =
        (2 * height -
          previous[index] +
          a * (current[index - 1] + current[index + 1] - 2 * height) +
          b *
            (current[index - columns] +
              current[index + columns] -
              2 * height)) *
        damping[index];
      // Reuse `previous` as the output buffer, then swap.
      previous[index] = next;
      const magnitude = next < 0 ? -next : next;
      if (magnitude > peak) {
        peak = magnitude;
      }
    }
  }
  field.previous = current;
  field.current = previous;
  return peak;
}

/** Σ h² — a cheap energy proxy for tests and diagnostics. */
export function fieldEnergy(field: WaterField): number {
  let energy = 0;
  for (const height of field.current) {
    energy += height * height;
  }
  return energy;
}

export function peakHeight(field: WaterField): number {
  let peak = 0;
  for (const height of field.current) {
    const magnitude = height < 0 ? -height : height;
    if (magnitude > peak) {
      peak = magnitude;
    }
  }
  return peak;
}

export function isFieldIdle(peak: number): boolean {
  return peak < WATER_CONFIG.idleThreshold;
}

export function clearWaterField(field: WaterField): void {
  field.current.fill(0);
  field.previous.fill(0);
}

/**
 * Whole fixed steps due after `elapsedMs` plus the carried remainder, capped
 * at `maxStepsPerFrame` (the excess time is dropped, never queued).
 */
export function stepsForElapsed(
  elapsedMs: number,
  carriedMs: number
): { steps: number; carriedMs: number } {
  const stepMs = 1000 / WATER_CONFIG.stepHz;
  const total = Math.max(0, elapsedMs) + carriedMs;
  const due = Math.floor(total / stepMs);
  if (due > WATER_CONFIG.maxStepsPerFrame) {
    return { steps: WATER_CONFIG.maxStepsPerFrame, carriedMs: 0 };
  }
  return { steps: due, carriedMs: total - due * stepMs };
}
