// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  UpdateCheckResultDto,
  UpdateDownloadProgressDto,
  UpdaterInfoDto
} from '../api/updates.contracts';
import { UPDATE_STATUSES } from '../model/update-state';
import { useAppUpdater } from './use-app-updater';
import type { UseAppUpdaterResult } from './use-app-updater';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
  getUpdaterInfo: vi.fn<() => Promise<UpdaterInfoDto>>(),
  checkForUpdate: vi.fn<() => Promise<UpdateCheckResultDto>>(),
  installUpdate: vi.fn<() => Promise<void>>(),
  onUpdateDownloadProgress:
    vi.fn<
      (
        handler: (payload: UpdateDownloadProgressDto) => void
      ) => Promise<() => void>
    >(),
  onMenuCheckForUpdates: vi.fn<(handler: () => void) => Promise<() => void>>()
}));

vi.mock('../api/updates-client', () => ({
  getUpdaterInfo: mocks.getUpdaterInfo,
  checkForUpdate: mocks.checkForUpdate,
  installUpdate: mocks.installUpdate,
  onUpdateDownloadProgress: mocks.onUpdateDownloadProgress,
  onMenuCheckForUpdates: mocks.onMenuCheckForUpdates
}));

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.clearAllMocks();
});

function mountHook(onMenuTrigger?: () => void) {
  let latest: UseAppUpdaterResult | null = null;

  function Harness() {
    latest = useAppUpdater(onMenuTrigger);
    return null;
  }

  host = document.createElement('div');
  document.body.append(host);
  const currentRoot = createRoot(host);
  root = currentRoot;
  act(() => {
    currentRoot.render(<Harness />);
  });

  return {
    get current(): UseAppUpdaterResult {
      if (!latest) {
        throw new Error('Hook not rendered');
      }
      return latest;
    }
  };
}

async function flushPromises() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('useAppUpdater', () => {
  it('runs a silent check on mount when configured and surfaces available update toast', async () => {
    const unlistenProgress = vi.fn();
    const unlistenMenu = vi.fn();
    mocks.getUpdaterInfo.mockResolvedValue({
      currentVersion: '0.4.1',
      isConfigured: true
    });
    mocks.checkForUpdate.mockResolvedValue({
      status: 'available',
      currentVersion: '0.4.1',
      version: '0.5.0',
      publishedAt: '2026-12-25T12:00:00Z',
      notes: 'Release notes'
    });
    mocks.onUpdateDownloadProgress.mockResolvedValue(unlistenProgress);
    mocks.onMenuCheckForUpdates.mockResolvedValue(unlistenMenu);

    const hook = mountHook();
    await flushPromises();

    expect(hook.current.currentVersion).toBe('0.4.1');
    expect(hook.current.status).toBe(UPDATE_STATUSES.available);
    expect(hook.current.availableUpdate?.version).toBe('0.5.0');
    expect(hook.current.showUpdateToast).toBe(true);

    act(() => hook.current.dismissToast());
    expect(hook.current.showUpdateToast).toBe(false);

    act(() => root?.unmount());
    root = null;
    expect(unlistenProgress).toHaveBeenCalledTimes(1);
    expect(unlistenMenu).toHaveBeenCalledTimes(1);
  });

  it('skips startup check when updater is not configured', async () => {
    mocks.getUpdaterInfo.mockResolvedValue({
      currentVersion: '0.4.1',
      isConfigured: false
    });
    mocks.onUpdateDownloadProgress.mockResolvedValue(vi.fn());
    mocks.onMenuCheckForUpdates.mockResolvedValue(vi.fn());

    const hook = mountHook();
    await flushPromises();

    expect(hook.current.status).toBe(UPDATE_STATUSES.notConfigured);
    expect(mocks.checkForUpdate).not.toHaveBeenCalled();
  });

  it('tracks download progress during install and surfaces errors on failure', async () => {
    let progressHandler: ((payload: UpdateDownloadProgressDto) => void) | null =
      null;
    mocks.getUpdaterInfo.mockResolvedValue({
      currentVersion: '0.4.1',
      isConfigured: true
    });
    mocks.checkForUpdate.mockResolvedValue({
      status: 'up_to_date',
      currentVersion: '0.4.1'
    });
    mocks.onUpdateDownloadProgress.mockImplementation(async handler => {
      progressHandler = handler;
      return () => {};
    });
    mocks.onMenuCheckForUpdates.mockResolvedValue(vi.fn());
    mocks.installUpdate.mockImplementation(async () => {
      progressHandler?.({ downloadedBytes: 75, totalBytes: 100, percent: 75 });
      throw new Error('network error');
    });

    const hook = mountHook();
    await flushPromises();

    await act(async () => {
      await hook.current.installNow();
    });

    expect(hook.current.progress?.percent).toBe(75);
    expect(hook.current.status).toBe(UPDATE_STATUSES.error);
    expect(hook.current.errorMessage).toBe(
      'Could not install the update. Try again later.'
    );
  });
});
