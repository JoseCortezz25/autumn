import { describe, expect, it } from 'vitest';
import {
  REDUCED_TIDE_TIMING,
  TIDE_GLYPHS,
  TIDE_PHASES,
  TIDE_TIMING,
  TIDE_TONES,
  hasTideCovered,
  phaseAmplitude,
  pickKnowledgeFragments,
  surfaceOffset,
  swellAmplitude,
  tideCell,
  tideFrameAt,
  tideOpacity,
  toFragmentText,
  undercurrent,
  valueNoise,
  waterLevel
} from './tide-wave';

const { riseMs, recedeMs, holdCapMs } = TIDE_TIMING;

describe('tide timeline', () => {
  it('stays under a second when creation is already done', () => {
    expect(riseMs + recedeMs).toBeLessThan(1000);
    expect(tideFrameAt(0, 50).phase).toBe(TIDE_PHASES.rise);
    expect(tideFrameAt(riseMs / 2, 50)).toEqual({
      phase: TIDE_PHASES.rise,
      progress: 0.5
    });
    // Settled during the rise: recede right after it, no waiting.
    expect(tideFrameAt(riseMs + 1, 50).phase).toBe(TIDE_PHASES.recede);
    expect(tideFrameAt(riseMs + recedeMs, 50).phase).toBe(TIDE_PHASES.done);
  });

  it('holds at full coverage while creation is pending', () => {
    expect(tideFrameAt(riseMs + 300, null).phase).toBe(TIDE_PHASES.hold);
    // Settles at 900 ms: recedes from then on.
    expect(tideFrameAt(899, 900).phase).toBe(TIDE_PHASES.hold);
    expect(tideFrameAt(900, 900)).toEqual({
      phase: TIDE_PHASES.recede,
      progress: 0
    });
    expect(tideFrameAt(900 + recedeMs, 900).phase).toBe(TIDE_PHASES.done);
  });

  it('gives up holding after the cap and reveals anyway', () => {
    const capped = riseMs + holdCapMs;
    expect(tideFrameAt(capped - 1, null).phase).toBe(TIDE_PHASES.hold);
    expect(tideFrameAt(capped + 1, null).phase).toBe(TIDE_PHASES.recede);
    expect(tideFrameAt(capped + recedeMs, null).phase).toBe(TIDE_PHASES.done);
    // Settling after the cap does not restart anything.
    expect(tideFrameAt(capped + 10, capped + 5).progress).toBeCloseTo(
      10 / recedeMs
    );
  });

  it('reports coverage once the rise is over', () => {
    expect(hasTideCovered(tideFrameAt(riseMs - 1, null))).toBe(false);
    expect(hasTideCovered(tideFrameAt(riseMs, null))).toBe(true);
  });

  it('reduced motion is a short crossfade', () => {
    const { riseMs: fadeIn, recedeMs: fadeOut } = REDUCED_TIDE_TIMING;
    expect(fadeIn + fadeOut).toBeLessThan(400);
    expect(tideFrameAt(fadeIn + fadeOut, 0, REDUCED_TIDE_TIMING).phase).toBe(
      TIDE_PHASES.done
    );
  });
});

describe('water level and surface', () => {
  const height = 800;
  const amplitude = swellAmplitude(height);

  it('rises from below the bottom to past the top, then recedes', () => {
    const at = (elapsed: number, settled: number | null) =>
      waterLevel(tideFrameAt(elapsed, settled), height, amplitude);
    expect(at(0, null)).toBeGreaterThan(height + amplitude * 1.5);
    expect(at(riseMs / 2, null)).toBeLessThan(height);
    expect(at(riseMs / 2, null)).toBeGreaterThan(0);
    // The crest, at its highest swell, has cleared the top row.
    expect(
      at(riseMs, null) + amplitude * phaseAmplitude(tideFrameAt(riseMs, null))
    ).toBeLessThan(0);
    // Monotonic rise.
    let previous = Infinity;
    for (let t = 0; t < riseMs; t += 20) {
      const level = at(t, null);
      expect(level).toBeLessThanOrEqual(previous);
      previous = level;
    }
    expect(at(riseMs + recedeMs - 1, 0)).toBeGreaterThan(height * 0.9);
  });

  it('has a natural, non-flat crest that moves sideways', () => {
    const width = 1100;
    const samples = Array.from({ length: 60 }, (_, i) =>
      surfaceOffset((i / 59) * width, 0.3, width, amplitude)
    );
    const spread = Math.max(...samples) - Math.min(...samples);
    expect(spread).toBeGreaterThan(amplitude * 0.6);
    expect(Math.max(...samples.map(Math.abs))).toBeLessThanOrEqual(
      amplitude * 1.11
    );
    const later = surfaceOffset(300, 0.6, width, amplitude);
    expect(later).not.toBeCloseTo(surfaceOffset(300, 0.3, width, amplitude));
  });

  it('keeps value noise smooth and bounded', () => {
    for (let x = 0; x < 20; x += 0.37) {
      const value = valueNoise(x);
      expect(value).toBeGreaterThanOrEqual(-1);
      expect(value).toBeLessThanOrEqual(1);
      expect(Math.abs(valueNoise(x + 0.01) - value)).toBeLessThan(0.1);
    }
  });

  it('fades the layer out only near the end of the recede', () => {
    expect(tideOpacity({ phase: TIDE_PHASES.rise, progress: 0.5 })).toBe(1);
    expect(tideOpacity({ phase: TIDE_PHASES.recede, progress: 0.2 })).toBe(1);
    expect(
      tideOpacity({ phase: TIDE_PHASES.recede, progress: 0.8 })
    ).toBeLessThan(1);
    expect(tideOpacity({ phase: TIDE_PHASES.done, progress: 1 })).toBe(0);
  });
});

describe('glyph choice by depth', () => {
  const last = TIDE_GLYPHS.length - 1;

  it('uses the densest glyphs in the accent at the crest', () => {
    for (const jitter of [0.1, 0.5, 0.9]) {
      const cell = tideCell(0.4, jitter, 0.5);
      expect(cell?.tone).toBe(0);
      expect(cell?.glyph).toBeGreaterThanOrEqual(last - 2);
    }
  });

  it('gets sparser and more muted with depth', () => {
    const glyphAt = (depth: number) => tideCell(depth, 0.5, 0.2)?.glyph ?? 0;
    expect(glyphAt(1.5)).toBeGreaterThan(glyphAt(6));
    const toneAt = (depth: number) => tideCell(depth, 0.5, 0.2)?.tone ?? 0;
    expect(toneAt(10)).toBe(TIDE_TONES - 1);
    expect(toneAt(1.2)).toBeLessThan(toneAt(10));
    // The deep leaves more empty cells than the surface.
    const drawn = (depth: number) =>
      Array.from({ length: 100 }, (_, i) =>
        tideCell(depth, ((i * 37) % 100) / 100, i / 100)
      ).filter(Boolean).length;
    expect(drawn(12)).toBeLessThan(drawn(1.5));
    expect(drawn(12)).toBeGreaterThan(0);
  });

  it('throws only a little spray above the crest', () => {
    expect(tideCell(-2, 0, 0)).toBeNull();
    expect(tideCell(-0.3, 0.05, 0)?.tone).toBe(0);
    expect(tideCell(-0.3, 0.9, 0)).toBeNull();
  });

  it('only returns glyphs from the set (never the blank)', () => {
    for (let depth = -2; depth < 15; depth += 0.25) {
      for (const jitter of [0, 0.3, 0.6, 0.99]) {
        const cell = tideCell(depth, jitter, jitter);
        if (cell) {
          expect(cell.glyph).toBeGreaterThan(0);
          expect(cell.glyph).toBeLessThanOrEqual(last);
          expect(cell.tone).toBeLessThan(TIDE_TONES);
        }
      }
    }
  });
});

describe('knowledge fragments', () => {
  const sequence = (values: number[]) => {
    let index = 0;
    return () => values[index++ % values.length];
  };

  it('picks distinct fragments of the given titles only', () => {
    const titles = ['Roadmap', 'Field notes', 'Roadmap', '  ', 'Reading list'];
    const fragments = pickKnowledgeFragments(
      titles,
      5,
      sequence([0.1, 0.7, 0.4])
    );
    expect(fragments.map(f => f.text).sort()).toEqual([
      'Field notes',
      'Reading list',
      'Roadmap'
    ]);
    for (const fragment of fragments) {
      expect(fragment.x).toBeGreaterThanOrEqual(0);
      expect(fragment.x).toBeLessThan(1);
      expect(fragment.y).toBeGreaterThan(0);
      expect(fragment.y).toBeLessThan(1);
    }
  });

  it('returns nothing without notes and respects the count', () => {
    expect(pickKnowledgeFragments([], 4, Math.random)).toEqual([]);
    const many = Array.from({ length: 20 }, (_, i) => `Note ${i}`);
    expect(pickKnowledgeFragments(many, 4, Math.random)).toHaveLength(4);
  });

  it('shortens long titles at a word boundary', () => {
    expect(toFragmentText('Short')).toBe('Short');
    const long = toFragmentText(
      'A very long note title about the quarterly planning offsite'
    );
    expect(long.length).toBeLessThanOrEqual(27);
    expect(long.endsWith('…')).toBe(true);
  });
});

describe('undercurrent', () => {
  it('forms narrow bands in [0, 1] that drift over time', () => {
    const values = Array.from({ length: 400 }, (_, i) =>
      undercurrent(i % 40, Math.floor(i / 40), 0.5)
    );
    expect(values.every(v => v >= 0 && v <= 1)).toBe(true);
    const strong = values.filter(v => v > 0.5).length;
    expect(strong).toBeGreaterThan(0);
    expect(strong).toBeLessThan(values.length * 0.25);
    expect(undercurrent(10, 4, 0.5)).not.toBeCloseTo(undercurrent(10, 4, 0.9));
  });

  it('raises density and glyph weight in the deep', () => {
    const calm = tideCell(12, 0.5, 0.5, 0);
    const flowing = tideCell(12, 0.5, 0.5, 1);
    expect(flowing?.glyph ?? 0).toBeGreaterThan(calm?.glyph ?? 0);
  });
});
