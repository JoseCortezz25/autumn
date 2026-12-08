// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_TRANSPARENCY_SETTING,
  TRANSPARENCY_ATTRIBUTE,
  TRANSPARENCY_INTENSITY_ATTRIBUTE
} from '../model/transparency';
import type { TransparencySetting } from '../model/transparency';
import { useTransparencySetting } from './use-transparency-setting';
import type { TransparencyControl } from './use-transparency-setting';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const getTransparencySettingMock = vi.fn<() => Promise<TransparencySetting>>();
const setTransparencySettingMock =
  vi.fn<(setting: TransparencySetting) => Promise<TransparencySetting>>();

vi.mock('../api/theme-client', () => ({
  getTransparencySetting: () => getTransparencySettingMock(),
  setTransparencySetting: (setting: TransparencySetting) =>
    setTransparencySettingMock(setting)
}));

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

let root: Root | null = null;
let host: HTMLElement | null = null;
let latest: TransparencyControl | null = null;

function Harness() {
  latest = useTransparencySetting();
  return null;
}

function mount(): TransparencyControl {
  host = document.createElement('div');
  document.body.append(host);
  const currentRoot = createRoot(host);
  root = currentRoot;
  act(() => {
    currentRoot.render(createElement(Harness));
  });
  if (!latest) {
    throw new Error('Harness did not render');
  }
  return latest;
}

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  latest = null;
  getTransparencySettingMock.mockReset();
  setTransparencySettingMock.mockReset();
  document.documentElement.removeAttribute(TRANSPARENCY_ATTRIBUTE);
  document.documentElement.removeAttribute(TRANSPARENCY_INTENSITY_ATTRIBUTE);
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

describe('useTransparencySetting', () => {
  it('loads the persisted preference via IPC and syncs html data attributes', async () => {
    const initial = deferred<TransparencySetting>();
    getTransparencySettingMock.mockReturnValue(initial.promise);

    mount();
    expect(latest?.setting).toEqual(DEFAULT_TRANSPARENCY_SETTING);
    expect(document.documentElement.getAttribute(TRANSPARENCY_ATTRIBUTE)).toBe(
      'on'
    );
    expect(
      document.documentElement.getAttribute(TRANSPARENCY_INTENSITY_ATTRIBUTE)
    ).toBe('subtle');

    await act(async () => {
      initial.resolve({ enabled: false, intensity: 'strong' });
      await initial.promise;
    });

    expect(latest?.setting).toEqual({ enabled: false, intensity: 'strong' });
    expect(document.documentElement.getAttribute(TRANSPARENCY_ATTRIBUTE)).toBe(
      'off'
    );
    expect(
      document.documentElement.getAttribute(TRANSPARENCY_INTENSITY_ATTRIBUTE)
    ).toBe('strong');
  });

  it('merges rapid sibling updates without dropping fields and serializes writes', async () => {
    getTransparencySettingMock.mockResolvedValue({
      enabled: false,
      intensity: 'subtle'
    });
    const firstWrite = deferred<TransparencySetting>();
    const secondWrite = deferred<TransparencySetting>();
    setTransparencySettingMock
      .mockReturnValueOnce(firstWrite.promise)
      .mockReturnValueOnce(secondWrite.promise);

    mount();
    await flushMicrotasks();

    act(() => {
      latest?.setEnabled(true);
      latest?.setIntensity('strong');
    });

    expect(latest?.setting).toEqual({ enabled: true, intensity: 'strong' });
    expect(document.documentElement.getAttribute(TRANSPARENCY_ATTRIBUTE)).toBe(
      'on'
    );
    expect(
      document.documentElement.getAttribute(TRANSPARENCY_INTENSITY_ATTRIBUTE)
    ).toBe('strong');

    await flushMicrotasks();
    // Second write waits for the first IPC call to finish.
    expect(setTransparencySettingMock).toHaveBeenCalledTimes(1);
    expect(setTransparencySettingMock).toHaveBeenNthCalledWith(1, {
      enabled: true,
      intensity: 'subtle'
    });

    await act(async () => {
      firstWrite.resolve({ enabled: true, intensity: 'subtle' });
      await firstWrite.promise;
    });
    await flushMicrotasks();

    expect(setTransparencySettingMock).toHaveBeenCalledTimes(2);
    expect(setTransparencySettingMock).toHaveBeenNthCalledWith(2, {
      enabled: true,
      intensity: 'strong'
    });

    await act(async () => {
      secondWrite.resolve({ enabled: true, intensity: 'strong' });
      await secondWrite.promise;
    });
    expect(latest?.setting).toEqual({ enabled: true, intensity: 'strong' });
  });

  it('rolls back optimistic state and html attributes when IPC fails', async () => {
    getTransparencySettingMock.mockResolvedValue({
      enabled: true,
      intensity: 'balanced'
    });
    const write = deferred<TransparencySetting>();
    setTransparencySettingMock.mockReturnValueOnce(write.promise);

    mount();
    await flushMicrotasks();

    act(() => {
      latest?.setEnabled(false);
    });
    expect(latest?.setting).toEqual({ enabled: false, intensity: 'balanced' });
    expect(document.documentElement.getAttribute(TRANSPARENCY_ATTRIBUTE)).toBe(
      'off'
    );

    await act(async () => {
      write.reject(new Error('disk full'));
      await write.promise.catch(() => undefined);
    });
    await flushMicrotasks();

    expect(latest?.setting).toEqual({ enabled: true, intensity: 'balanced' });
    expect(document.documentElement.getAttribute(TRANSPARENCY_ATTRIBUTE)).toBe(
      'on'
    );
    expect(
      document.documentElement.getAttribute(TRANSPARENCY_INTENSITY_ATTRIBUTE)
    ).toBe('balanced');
  });

  it('ignores stale initial load results after the user already changed settings', async () => {
    const initial = deferred<TransparencySetting>();
    getTransparencySettingMock.mockReturnValue(initial.promise);
    setTransparencySettingMock.mockResolvedValue({
      enabled: false,
      intensity: 'subtle'
    });

    mount();
    act(() => {
      latest?.setEnabled(false);
    });

    await act(async () => {
      initial.resolve({ enabled: true, intensity: 'strong' });
      await initial.promise;
    });
    await flushMicrotasks();

    expect(latest?.setting).toEqual({ enabled: false, intensity: 'subtle' });
  });
});
