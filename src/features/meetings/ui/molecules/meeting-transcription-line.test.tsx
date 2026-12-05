// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MeetingTranscriptionLine } from './meeting-transcription-line';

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

describe('MeetingTranscriptionLine', () => {
  it('offers to transcribe with its hint beside the button', () => {
    const onAction = vi.fn();
    const host = render(
      <MeetingTranscriptionLine
        tone="offer"
        label="Runs on this computer."
        detail={null}
        percent={null}
        progressLabel="Transcription progress"
        actionLabel="Transcribe recording"
        onAction={onAction}
      />
    );
    const button = host.querySelector('button');
    expect(button?.textContent).toContain('Transcribe recording');
    expect(host.textContent).toContain('Runs on this computer.');
    expect(host.querySelector('[role="progressbar"]')).toBeNull();
    act(() => button?.click());
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('shows measured progress on a thin line with Cancel', () => {
    const onAction = vi.fn();
    const host = render(
      <MeetingTranscriptionLine
        tone="progress"
        label="Transcribing… 42%"
        detail={null}
        percent={42}
        progressLabel="Transcription progress"
        actionLabel="Cancel"
        onAction={onAction}
      />
    );
    const bar = host.querySelector('[role="progressbar"]');
    expect(bar?.getAttribute('aria-valuenow')).toBe('42');
    expect(bar?.getAttribute('aria-label')).toBe('Transcription progress');
    expect(host.querySelector('[role="status"]')?.textContent).toBe(
      'Transcribing… 42%'
    );
    act(() => host.querySelector('button')?.click());
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('leaves an unmeasured step without a value', () => {
    const host = render(
      <MeetingTranscriptionLine
        tone="progress"
        label="Preparing the transcription…"
        detail={null}
        percent={null}
        progressLabel="Transcription progress"
        actionLabel="Cancel"
        onAction={vi.fn()}
      />
    );
    const bar = host.querySelector('[role="progressbar"]');
    expect(bar?.hasAttribute('aria-valuenow')).toBe(false);
    expect(
      bar?.classList.contains('transcription-progress-bar--indeterminate')
    ).toBe(true);
  });

  it('announces a failure as an alert, without a progress line', () => {
    const host = render(
      <MeetingTranscriptionLine
        tone="error"
        label="The recording could not be read."
        detail={null}
        percent={null}
        progressLabel="Transcription progress"
        actionLabel={null}
        onAction={vi.fn()}
      />
    );
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      'The recording could not be read.'
    );
    expect(host.querySelector('[role="progressbar"]')).toBeNull();
    expect(host.querySelector('button')).toBeNull();
  });
});
