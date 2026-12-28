// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UPDATE_STATUSES } from '../../model/update-state';
import { ABOUT_LINKS, AboutPanel } from './about-panel';
import type { AboutPanelProps } from './about-panel';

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

function render(overrides: Partial<AboutPanelProps> = {}) {
  const props: AboutPanelProps = {
    currentVersion: '0.4.1',
    status: UPDATE_STATUSES.upToDate,
    availableUpdate: null,
    progress: null,
    errorMessage: null,
    onCheckForUpdates: vi.fn(),
    onInstallUpdate: vi.fn(),
    onOpenExternalUrl: vi.fn(),
    ...overrides
  };
  host = document.createElement('div');
  document.body.append(host);
  const currentRoot = createRoot(host);
  root = currentRoot;
  act(() => {
    currentRoot.render(<AboutPanel {...props} />);
  });
  return { props, host };
}

describe('AboutPanel', () => {
  it('displays the installed version and triggers update checks', () => {
    const { props, host: container } = render();
    expect(container.textContent).toContain('Autumn');
    expect(container.textContent).toContain('v0.4.1');
    expect(container.textContent).toContain('Autumn v0.4.1 is up to date.');

    const checkButton = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button')
    ).find(button => button.textContent?.includes('Check for updates'));
    act(() => checkButton?.click());
    expect(props.onCheckForUpdates).toHaveBeenCalledTimes(1);
  });

  it('shows release notes and install button when a newer version is available', () => {
    const { props, host: container } = render({
      status: UPDATE_STATUSES.available,
      availableUpdate: {
        version: '0.5.0',
        publishedAt: '2026-12-28T00:00:00Z',
        notes: 'Added About tab in Settings.'
      }
    });

    expect(container.textContent).toContain('Autumn v0.5.0 is available.');
    expect(container.textContent).toContain('Added About tab in Settings.');

    const installButton = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button')
    ).find(button => button.textContent?.includes('Install and restart'));
    act(() => installButton?.click());
    expect(props.onInstallUpdate).toHaveBeenCalledTimes(1);
  });

  it('opens external links through the provided callback', () => {
    const { props, host: container } = render();
    const websiteButton = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button')
    ).find(button => button.textContent?.includes('Website'));
    const githubButton = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button')
    ).find(button => button.textContent?.includes('GitHub'));

    act(() => websiteButton?.click());
    act(() => githubButton?.click());

    expect(props.onOpenExternalUrl).toHaveBeenCalledWith(ABOUT_LINKS.website);
    expect(props.onOpenExternalUrl).toHaveBeenCalledWith(ABOUT_LINKS.github);
  });
});
