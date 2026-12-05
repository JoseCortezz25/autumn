// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MeetingLiveControls } from './meeting-live-controls';
import { toTrackRows } from '../../model/meeting-tracks';
import type { TrackView } from '../../model/meeting-tracks';
import { meetingTrackRowLabels } from '../../messages';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

function render(element: React.ReactElement): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(element));
  return host;
}

const LABELS = {
  pause: 'Pause',
  resume: 'Resume',
  stop: 'Stop',
  stopTitle: 'Stop recording',
  tracks: 'Audio tracks'
};

function renderControls(
  tracks: TrackView[],
  isPaused = false,
  handlers = {
    onTogglePause: vi.fn(),
    onStop: vi.fn(),
    onToggleMute: vi.fn()
  }
) {
  const host = render(
    <MeetingLiveControls
      isPaused={isPaused}
      timer={<span>01:02</span>}
      tracks={toTrackRows(tracks, meetingTrackRowLabels)}
      labels={LABELS}
      isPending={false}
      {...handlers}
    />
  );
  return { host, ...handlers };
}

describe('MeetingLiveControls', () => {
  it('shows a meter and a mute toggle per recorded track', () => {
    const { host, onToggleMute } = renderControls([
      {
        source: 'microphone',
        state: 'live',
        canToggleMute: true,
        isMuted: false
      },
      { source: 'system', state: 'muted', canToggleMute: true, isMuted: true }
    ]);
    const meters = host.querySelectorAll('canvas[role="img"]');
    expect(meters).toHaveLength(2);
    const toggles = Array.from(
      host.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')
    );
    expect(toggles.map(toggle => toggle.getAttribute('aria-label'))).toEqual([
      'Mute microphone',
      'Unmute call audio'
    ]);
    expect(toggles.map(toggle => toggle.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true'
    ]);
    act(() => toggles[1].click());
    expect(onToggleMute).toHaveBeenCalledWith('system');
  });

  it('says what an unrecorded track lacks in place of its meter', () => {
    const { host } = renderControls([
      {
        source: 'microphone',
        state: 'live',
        canToggleMute: true,
        isMuted: false
      },
      {
        source: 'system',
        state: 'unavailable',
        canToggleMute: false,
        isMuted: false
      }
    ]);
    expect(host.querySelectorAll('canvas')).toHaveLength(1);
    expect(
      host.querySelector('.meeting-live-controls__track--unavailable')
        ?.textContent
    ).toBe('Not recorded');
  });

  it('offers Pause, then Resume, and Stop', () => {
    const tracks: TrackView[] = [
      {
        source: 'microphone',
        state: 'live',
        canToggleMute: true,
        isMuted: false
      }
    ];
    const { host, onStop, onTogglePause } = renderControls(tracks);
    expect(host.querySelector('[aria-label="Pause"]')).not.toBeNull();
    const stop = host.querySelector<HTMLButtonElement>(
      'button[title="Stop recording"]'
    );
    expect(stop?.textContent).toBe('Stop');
    act(() => stop?.click());
    expect(onStop).toHaveBeenCalledTimes(1);
    act(() =>
      host.querySelector<HTMLButtonElement>('[aria-label="Pause"]')?.click()
    );
    expect(onTogglePause).toHaveBeenCalledTimes(1);

    act(() => root?.unmount());
    root = null;
    const paused = renderControls(tracks, true).host;
    expect(paused.querySelector('[aria-label="Resume"]')).not.toBeNull();
    expect(
      paused.querySelector('.meeting-live-controls--paused')
    ).not.toBeNull();
  });
});
