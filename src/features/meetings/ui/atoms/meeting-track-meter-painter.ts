import {
  METER_BAR_GAP_PX,
  METER_BAR_WIDTH_PX,
  METER_SAMPLE_INTERVAL_MS,
  clampUnit,
  meterBarCapacity,
  meterBarHeight,
  pushMeterLevel,
  smoothLevel
} from '../../model/voice-meter';
import type { VoiceMeterHandle } from '../../model/voice-meter';

/** Below this a level is drawn as silence, so the loop can stop. */
const SETTLED_LEVEL = 0.002;
/** A long gap between frames (hidden window, busy thread) counts as this much. */
const MAX_FRAME_GAP_MS = 250;

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)';

export interface MeterPainter extends VoiceMeterHandle {
  setResting: (isResting: boolean) => void;
  dispose: () => void;
}

/**
 * Draws a scrolling bar meter on one canvas, outside React. Each reading sets
 * a target; an animation frame loop eases the shown level toward it (fast
 * attack, slow release), samples it into the history every
 * `METER_SAMPLE_INTERVAL_MS` and scrolls the bars smoothly between samples.
 * The loop runs only while something moves and stops once everything is
 * silent. With reduced motion there is no loop: each reading steps in as a
 * bar. The ink is the canvas' CSS `color`, re-read when the theme changes.
 * The backing store follows the device pixel ratio, re-measured when it
 * changes (the window moves to another display, or the page zooms).
 */
export function createMeterPainter(canvas: HTMLCanvasElement): MeterPainter {
  const context = canvas.getContext('2d');
  const history: number[] = [];
  const reducedMotion = window.matchMedia(REDUCED_MOTION_QUERY);
  const darkScheme = window.matchMedia(DARK_SCHEME_QUERY);
  let width = 0;
  let height = 0;
  let capacity = meterBarCapacity(0);
  let target = 0;
  let shown = 0;
  let sinceSample = 0;
  let lastFrameAt: number | null = null;
  let frame: number | null = null;
  let isResting = false;
  let ink = '';

  function readInk() {
    ink = getComputedStyle(canvas).color;
  }

  function draw() {
    if (context === null || width <= 0 || height <= 0) {
      return;
    }
    const slot = METER_BAR_WIDTH_PX + METER_BAR_GAP_PX;
    const offset = sinceSample / METER_SAMPLE_INTERVAL_MS;
    const right = width - METER_BAR_WIDTH_PX;
    context.clearRect(0, 0, width, height);
    context.fillStyle = ink;
    context.beginPath();
    // k = 0 is the bar scrolling in (the live level); older bars sit to its left.
    for (let k = 0; k < capacity; k += 1) {
      const x = right - (k + offset) * slot;
      if (x + METER_BAR_WIDTH_PX < 0) {
        break;
      }
      const level = k === 0 ? shown : (history[history.length - k] ?? 0);
      const barHeight = meterBarHeight(isResting ? 0 : level, height);
      const y = (height - barHeight) / 2;
      if (typeof context.roundRect === 'function') {
        context.roundRect(
          x,
          y,
          METER_BAR_WIDTH_PX,
          barHeight,
          METER_BAR_WIDTH_PX / 2
        );
      } else {
        context.rect(x, y, METER_BAR_WIDTH_PX, barHeight);
      }
    }
    context.fill();
  }

  function isSettled(): boolean {
    return (
      target < SETTLED_LEVEL &&
      shown < SETTLED_LEVEL &&
      history.every(level => level < SETTLED_LEVEL)
    );
  }

  function tick(now: number) {
    frame = null;
    const elapsed =
      lastFrameAt === null ? 0 : Math.min(now - lastFrameAt, MAX_FRAME_GAP_MS);
    lastFrameAt = now;
    shown = smoothLevel(shown, target, elapsed);
    sinceSample += elapsed;
    while (sinceSample >= METER_SAMPLE_INTERVAL_MS) {
      pushMeterLevel(history, shown, capacity);
      sinceSample -= METER_SAMPLE_INTERVAL_MS;
    }
    draw();
    if (isSettled()) {
      lastFrameAt = null;
      return;
    }
    frame = requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (frame !== null) {
      cancelAnimationFrame(frame);
      frame = null;
    }
    lastFrameAt = null;
  }

  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    context?.setTransform(ratio, 0, 0, ratio, 0, 0);
    capacity = meterBarCapacity(width);
    if (history.length > capacity) {
      history.splice(0, history.length - capacity);
    }
    readInk();
    draw();
  }

  function clear() {
    stopLoop();
    history.length = 0;
    target = 0;
    shown = 0;
    sinceSample = 0;
    draw();
  }

  function push(level: number) {
    if (isResting) {
      return;
    }
    target = clampUnit(level);
    if (reducedMotion.matches) {
      // No easing and no scrolling between samples: one step per reading.
      stopLoop();
      shown = target;
      sinceSample = 0;
      pushMeterLevel(history, target, capacity);
      draw();
      return;
    }
    if (frame === null && !isSettled()) {
      frame = requestAnimationFrame(tick);
    }
  }

  function repaintInk() {
    readInk();
    draw();
  }

  // A `(resolution: Ndppx)` query fires once when the ratio leaves N, so it is
  // re-armed for the new ratio on every change.
  let resolutionQuery: MediaQueryList | null = null;

  function watchResolution() {
    resolutionQuery?.removeEventListener('change', handleResolutionChange);
    resolutionQuery = window.matchMedia(
      `(resolution: ${window.devicePixelRatio || 1}dppx)`
    );
    resolutionQuery.addEventListener('change', handleResolutionChange);
  }

  function handleResolutionChange() {
    resize();
    watchResolution();
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas);
  const themeObserver = new MutationObserver(repaintInk);
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme']
  });
  darkScheme.addEventListener('change', repaintInk);
  watchResolution();
  resize();

  return {
    push,
    clear,
    setResting(next: boolean) {
      isResting = next;
      if (next) {
        clear();
      }
      // The resting ink comes from a CSS class React just toggled.
      repaintInk();
    },
    dispose() {
      stopLoop();
      resizeObserver.disconnect();
      themeObserver.disconnect();
      darkScheme.removeEventListener('change', repaintInk);
      resolutionQuery?.removeEventListener('change', handleResolutionChange);
      resolutionQuery = null;
    }
  };
}
