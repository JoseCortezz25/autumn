import { useEffect, useImperativeHandle, useRef } from 'react';
import type { Ref } from 'react';
import type { VoiceMeterHandle } from '../../model/voice-meter';
import { createMeterPainter } from './meeting-track-meter-painter';
import type { MeterPainter } from './meeting-track-meter-painter';
import './meeting-track-meter.css';

/** The ink of a meter: one hue per track, neutral for the combined meter. */
export const TRACK_METER_TONES = {
  microphone: 'microphone',
  system: 'system',
  neutral: 'neutral'
} as const;

export type TrackMeterTone =
  (typeof TRACK_METER_TONES)[keyof typeof TRACK_METER_TONES];

export interface MeetingTrackMeterProps {
  tone: TrackMeterTone;
  /** Not being heard (muted, paused, not started): flat, dimmed bars. */
  isResting?: boolean;
  label: string;
  /**
   * Level feed. Readings arrive about 9 times a second for up to three meters;
   * as props they would re-render every parent each time, so they go through
   * this imperative handle and only repaint the canvas.
   */
  ref?: Ref<VoiceMeterHandle>;
}

/**
 * Scrolling level meter: slim rounded bars, newest on the right, drawn on one
 * canvas in the track's color (see `createMeterPainter`). Silence rests as a
 * flat row of short pills; resting meters are dimmed.
 */
export function MeetingTrackMeter({
  tone,
  isResting = false,
  label,
  ref
}: MeetingTrackMeterProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const painterRef = useRef<MeterPainter | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) {
      return;
    }
    const painter = createMeterPainter(canvas);
    painterRef.current = painter;
    return () => {
      painter.dispose();
      painterRef.current = null;
    };
  }, []);

  useEffect(() => {
    painterRef.current?.setResting(isResting);
  }, [isResting, tone]);

  useImperativeHandle(
    ref,
    () => ({
      push: level => painterRef.current?.push(level),
      clear: () => painterRef.current?.clear()
    }),
    []
  );

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={label}
      className={[
        'meeting-track-meter',
        `meeting-track-meter--${tone}`,
        isResting ? 'meeting-track-meter--resting' : ''
      ]
        .filter(Boolean)
        .join(' ')}
    />
  );
}
