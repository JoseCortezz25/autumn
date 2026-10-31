import { useEffect, useMemo, useRef, useState } from 'react';
import { useCssTokens } from '@/shared/hooks/use-css-tokens';
import { usePrefersReducedMotion } from '@/shared/hooks/use-prefers-reduced-motion';
import { createTideRenderer } from '../../canvas/tide-renderer';
import type { TidePalette, TideRenderer } from '../../canvas/tide-renderer';
import {
  REDUCED_TIDE_TIMING,
  TIDE_PHASES,
  TIDE_TIMING,
  hasTideCovered,
  pickKnowledgeFragments,
  tideFrameAt
} from '../../model/tide-wave';
import './tide-transition.css';

const TIDE_TOKENS = {
  crest: '--tide-crest',
  swell: '--tide-swell',
  deep: '--tide-deep',
  water: '--tide-water',
  knowledge: '--tide-knowledge',
  font: '--font-mono'
} as const;

/** Note-title fragments drifting in the water. */
const FRAGMENT_COUNT = 5;

export interface TideTransitionProps {
  /** A new id plays the tide once; `null` when idle. */
  runId: number | null;
  /** Note creation finished (either way): the water may recede. */
  isSettled: boolean;
  /** Titles of the already-loaded notes, drifting as "knowledge". */
  titles: ReadonlyArray<string>;
  /** The area is fully under water (or the tide was skipped). */
  onCovered: () => void;
  onFinished: () => void;
}

/**
 * Home → New note: a tide of ASCII glyphs rises over the main area, holds
 * while the note is being created, and recedes to reveal it. Decorative:
 * hidden from assistive tech; a click or any key skips it.
 */
export function TideTransition({
  runId,
  isSettled,
  titles,
  onCovered,
  onFinished
}: TideTransitionProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<TideRenderer | null>(null);
  const tokens = useCssTokens(TIDE_TOKENS);
  const isReducedMotion = usePrefersReducedMotion();
  const [isBlocking, setIsBlocking] = useState(false);
  const palette = useMemo<TidePalette>(
    () => ({
      crest: tokens.crest,
      swell: tokens.swell,
      deep: tokens.deep,
      water: tokens.water,
      knowledge: tokens.knowledge,
      fontFamily: tokens.font || 'monospace'
    }),
    [tokens]
  );
  const latest = useRef({
    isSettled,
    titles,
    onCovered,
    onFinished,
    isReducedMotion,
    palette
  });

  useEffect(() => {
    latest.current = {
      isSettled,
      titles,
      onCovered,
      onFinished,
      isReducedMotion,
      palette
    };
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    rendererRef.current = createTideRenderer(canvas);
    rendererRef.current?.setPalette(latest.current.palette);
    return () => {
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    rendererRef.current?.setPalette(palette);
  }, [palette]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const renderer = rendererRef.current;
    if (runId === null || !canvas) {
      return;
    }
    const isReduced = latest.current.isReducedMotion;
    const timing = isReduced ? REDUCED_TIDE_TIMING : TIDE_TIMING;
    if (renderer) {
      renderer.resize(
        canvas.clientWidth,
        canvas.clientHeight,
        window.devicePixelRatio || 1
      );
      renderer.setFragments(
        pickKnowledgeFragments(
          latest.current.titles,
          FRAGMENT_COUNT,
          Math.random
        )
      );
    }
    let startMs: number | null = null;
    let settledAtMs: number | null = null;
    let hasCovered = false;
    let frameId: number | null = null;
    let isFinished = false;
    setIsBlocking(true);

    function cover() {
      if (!hasCovered) {
        hasCovered = true;
        setIsBlocking(false);
        latest.current.onCovered();
      }
    }

    function finish() {
      if (isFinished) {
        return;
      }
      isFinished = true;
      if (frameId !== null) {
        cancelAnimationFrame(frameId);
        frameId = null;
      }
      renderer?.clear();
      cover();
      latest.current.onFinished();
    }

    function tick(now: number) {
      frameId = null;
      startMs ??= now;
      const elapsed = now - startMs;
      if (latest.current.isSettled && settledAtMs === null) {
        settledAtMs = elapsed;
      }
      const frame = tideFrameAt(elapsed, settledAtMs, timing);
      if (hasTideCovered(frame)) {
        cover();
      }
      if (frame.phase === TIDE_PHASES.done || !renderer) {
        finish();
        return;
      }
      renderer.draw(frame, elapsed / 1000, isReduced);
      frameId = requestAnimationFrame(tick);
    }

    frameId = requestAnimationFrame(tick);
    window.addEventListener('keydown', finish, { capture: true });
    window.addEventListener('pointerdown', finish, { capture: true });
    return () => {
      window.removeEventListener('keydown', finish, { capture: true });
      window.removeEventListener('pointerdown', finish, { capture: true });
      if (frameId !== null) {
        cancelAnimationFrame(frameId);
      }
    };
  }, [runId]);

  const classes = ['tide-transition'];
  if (runId !== null) {
    classes.push('is-running');
  }
  if (isBlocking && runId !== null) {
    classes.push('is-blocking');
  }
  return (
    <canvas className={classes.join(' ')} ref={canvasRef} aria-hidden="true" />
  );
}
