import type { WaterField } from './water-field';

/**
 * Drop "figures" injected into the height field. Each press picks a kind
 * different from the previous one, with randomized size, strength and
 * rotation, so consecutive drops never draw the same wave pattern.
 *
 * Offsets and radii are in column units; vertical distances are converted
 * with the cell aspect so figures are not stretched by tall ASCII cells.
 */

export const DROP_KINDS = {
  heavy: 'heavy',
  cluster: 'cluster',
  streak: 'streak',
  ring: 'ring',
  star: 'star',
  ellipse: 'ellipse'
} as const;

export type DropKind = (typeof DROP_KINDS)[keyof typeof DROP_KINDS];

const KIND_LIST = Object.values(DROP_KINDS);
/** Heights are clamped so stacked drops cannot blow the field up. */
const MAX_HEIGHT = 2.5;

export type RandomSource = () => number;

/** Elliptical cosine bump (a depression for positive `strength`). */
export interface BumpStamp {
  shape: 'bump';
  dx: number;
  dy: number;
  radiusX: number;
  radiusY: number;
  angle: number;
  strength: number;
}

/** Annulus of radius `radius` and half-width `thickness`. */
export interface RingStamp {
  shape: 'ring';
  dx: number;
  dy: number;
  radius: number;
  thickness: number;
  strength: number;
}

export type DropStamp = BumpStamp | RingStamp;

function between(random: RandomSource, min: number, max: number): number {
  return min + (max - min) * random();
}

function bump(
  dx: number,
  dy: number,
  radius: number,
  strength: number
): BumpStamp {
  return {
    shape: 'bump',
    dx,
    dy,
    radiusX: radius,
    radiusY: radius,
    angle: 0,
    strength
  };
}

/** Bumps every `spacing` columns along a segment from the centre. */
function alongSegment(
  angle: number,
  length: number,
  radius: number,
  strength: number,
  spacing: number,
  taper: boolean
): BumpStamp[] {
  const stamps: BumpStamp[] = [];
  const count = Math.max(2, Math.round(length / spacing));
  for (let i = 0; i <= count; i += 1) {
    const t = i / count;
    const along = t * length;
    stamps.push(
      bump(
        Math.cos(angle) * along,
        Math.sin(angle) * along,
        radius,
        strength * (taper ? 1 - 0.55 * t : 1)
      )
    );
  }
  return stamps;
}

/** Any kind except `previous`, uniformly. */
export function pickDropKind(
  previous: DropKind | null,
  random: RandomSource
): DropKind {
  const choices = KIND_LIST.filter(kind => kind !== previous);
  return choices[
    Math.min(choices.length - 1, Math.floor(random() * choices.length))
  ];
}

export function createDrop(kind: DropKind, random: RandomSource): DropStamp[] {
  switch (kind) {
    case DROP_KINDS.heavy:
      return [bump(0, 0, between(random, 3.2, 5.2), between(random, 1.2, 1.6))];
    case DROP_KINDS.cluster: {
      const count = 3 + Math.floor(random() * 5);
      return Array.from({ length: count }, () => {
        const angle = random() * Math.PI * 2;
        const distance = between(random, 2, 10);
        return bump(
          Math.cos(angle) * distance,
          Math.sin(angle) * distance,
          between(random, 1.2, 2.4),
          between(random, 0.6, 1)
        );
      });
    }
    case DROP_KINDS.streak: {
      const angle = random() * Math.PI * 2;
      return alongSegment(
        angle,
        between(random, 10, 22),
        1.5,
        between(random, 0.5, 0.7),
        1.5,
        true
      );
    }
    case DROP_KINDS.ring:
      return [
        {
          shape: 'ring',
          dx: 0,
          dy: 0,
          radius: between(random, 3.5, 6.5),
          thickness: 1.5,
          strength: between(random, 0.8, 1.1)
        }
      ];
    case DROP_KINDS.star: {
      const arms = 4 + Math.floor(random() * 3);
      const rotation = random() * Math.PI * 2;
      const length = between(random, 5, 9);
      const stamps: DropStamp[] = [bump(0, 0, 2, 0.9)];
      for (let arm = 0; arm < arms; arm += 1) {
        const angle = rotation + (arm / arms) * Math.PI * 2;
        stamps.push(
          ...alongSegment(angle, length, 1.2, 0.5, 1.5, true).slice(1)
        );
      }
      return stamps;
    }
    case DROP_KINDS.ellipse:
      return [
        {
          shape: 'bump',
          dx: 0,
          dy: 0,
          radiusX: between(random, 6, 10),
          radiusY: between(random, 1.8, 3.2),
          angle: random() * Math.PI,
          strength: between(random, 1, 1.3)
        }
      ];
  }
}

/** Raised-cosine falloff: 1 at the centre, 0 at `distance ≥ 1`. */
export function cosineFalloff(distance: number): number {
  return distance >= 1 ? 0 : 0.5 * (1 + Math.cos(Math.PI * distance));
}

function stampExtent(stamp: DropStamp): number {
  return stamp.shape === 'ring'
    ? stamp.radius + stamp.thickness
    : Math.max(stamp.radiusX, stamp.radiusY);
}

function stampProfile(stamp: DropStamp, x: number, y: number): number {
  if (stamp.shape === 'ring') {
    const distance =
      Math.abs(Math.hypot(x, y) - stamp.radius) / stamp.thickness;
    return cosineFalloff(distance);
  }
  const cos = Math.cos(stamp.angle);
  const sin = Math.sin(stamp.angle);
  const u = (x * cos + y * sin) / stamp.radiusX;
  const v = (-x * sin + y * cos) / stamp.radiusY;
  return cosineFalloff(Math.sqrt(u * u + v * v));
}

/**
 * Pushes the surface down by each stamp around (column, row). `cellAspect`
 * is cellHeight / cellWidth.
 */
export function applyDrop(
  field: WaterField,
  column: number,
  row: number,
  stamps: readonly DropStamp[],
  cellAspect: number
): void {
  const { columns, rows, current } = field;
  for (const stamp of stamps) {
    const extent = stampExtent(stamp);
    const centerX = column + stamp.dx;
    const centerY = row + stamp.dy / cellAspect;
    const firstColumn = Math.max(1, Math.floor(centerX - extent));
    const lastColumn = Math.min(columns - 2, Math.ceil(centerX + extent));
    const firstRow = Math.max(1, Math.floor(centerY - extent / cellAspect));
    const lastRow = Math.min(
      rows - 2,
      Math.ceil(centerY + extent / cellAspect)
    );
    for (let r = firstRow; r <= lastRow; r += 1) {
      const y = (r - centerY) * cellAspect;
      for (let c = firstColumn; c <= lastColumn; c += 1) {
        const profile = stampProfile(stamp, c - centerX, y);
        if (profile > 0) {
          const index = r * columns + c;
          const next = current[index] - stamp.strength * profile;
          current[index] =
            next < -MAX_HEIGHT
              ? -MAX_HEIGHT
              : next > MAX_HEIGHT
                ? MAX_HEIGHT
                : next;
        }
      }
    }
  }
}
