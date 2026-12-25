// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UPDATE_STATUSES } from '../../model/update-state';
import { UpdateSection } from './update-section';
import type { UpdateSectionProps } from './update-section';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function render(overrides: Partial<UpdateSectionProps> = {}) {
  const props: UpdateSectionProps = {
    currentVersion: '0.4.1',
    status: UPDATE_STATUSES.idle,
    availableUpdate: null,
    progress: null,
    errorMessage: null,
    onCheckForUpdates: vi.fn(),
    onInstallUpdate: vi.fn(),
    ...overrides
  };
  host = document.createElement('div');
  document.body.append(host);
  const currentRoot = createRoot(host);
  root = currentRoot;
  act(() => {
    currentRoot.render(<UpdateSection {...props} />);
  });
  return { props, host };
}

describe('UpdateSection', () => {
  it('shows current version and invokes check callback', () => {
    const { props, host: container } = render();
    expect(container.textContent).toContain('Autumn v0.4.1');

    const checkButton = container.querySelector<HTMLButtonElement>('button');
    expect(checkButton?.disabled).toBe(false);
    act(() => checkButton?.click());
    expect(props.onCheckForUpdates).toHaveBeenCalledTimes(1);
  });

  it('shows install button when an update is available', () => {
    const { props, host: container } = render({
      status: UPDATE_STATUSES.available,
      availableUpdate: { version: '0.5.0', publishedAt: null, notes: null }
    });
    expect(container.textContent).toContain('Autumn v0.5.0 is available.');

    const buttons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button')
    );
    expect(buttons).toHaveLength(2);
    act(() => buttons[1]?.click());
    expect(props.onInstallUpdate).toHaveBeenCalledTimes(1);
  });

  it('shows download progress percentage and disables controls while downloading', () => {
    const { host: container } = render({
      status: UPDATE_STATUSES.downloading,
      progress: { downloadedBytes: 42, totalBytes: 100, percent: 42 }
    });
    expect(container.textContent).toContain('Downloading update (42%)…');
    const button = container.querySelector<HTMLButtonElement>('button');
    expect(button?.disabled).toBe(true);
  });

  it('disables check button when updater is not configured', () => {
    const { host: container } = render({
      status: UPDATE_STATUSES.notConfigured
    });
    expect(container.textContent).toContain('not configured');
    const button = container.querySelector<HTMLButtonElement>('button');
    expect(button?.disabled).toBe(true);
  });
});
