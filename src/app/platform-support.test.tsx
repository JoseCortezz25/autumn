// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import baseConfig from '../../src-tauri/tauri.conf.json';
import linuxConfig from '../../src-tauri/tauri.linux.conf.json';
import { sharedMessages } from '@/shared/i18n/messages';
import {
  closeWindow,
  minimizeWindow,
  toggleFullscreenWindow,
  toggleMaximizeWindow
} from '@/shared/ipc/window-client';
import {
  SHORTCUT_IDS,
  isMacPlatform,
  modifierLabel,
  shortcutLabel
} from './app-shortcuts';
import { AppTitleBar } from './ui/organisms/app-title-bar';
import type { TitleBarSplitToggle } from './ui/organisms/app-title-bar';

vi.mock('@/shared/ipc/window-client', () => ({
  closeWindow: vi.fn(() => Promise.resolve()),
  minimizeWindow: vi.fn(() => Promise.resolve()),
  toggleFullscreenWindow: vi.fn(() => Promise.resolve()),
  toggleMaximizeWindow: vi.fn(() => Promise.resolve())
}));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const USER_AGENTS = {
  windows:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  linux:
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  macos:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)'
} as const;

const { chrome } = sharedMessages;
const SPLIT_LABEL = 'Split view';

function mockUserAgent(userAgent: string): void {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('platform detection', () => {
  it.each([
    ['windows', 'Ctrl+', 'Ctrl+N', 'Ctrl+Shift+F'],
    ['linux', 'Ctrl+', 'Ctrl+N', 'Ctrl+Shift+F'],
    ['macos', '⌘', '⌘N', '⇧⌘F']
  ] as const)(
    'labels shortcuts for %s',
    (platform, modifier, newNote, focusSearch) => {
      mockUserAgent(USER_AGENTS[platform]);
      const isMac = isMacPlatform();

      expect(isMac).toBe(platform === 'macos');
      expect(modifierLabel(isMac)).toBe(modifier);
      expect(shortcutLabel(SHORTCUT_IDS.newNote, isMac)).toBe(newNote);
      expect(shortcutLabel(SHORTCUT_IDS.focusSearch, isMac)).toBe(focusSearch);
    }
  );
});

describe('AppTitleBar', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  function splitToggle(
    overrides: Partial<TitleBarSplitToggle> = {}
  ): TitleBarSplitToggle {
    return {
      isActive: false,
      isEnabled: true,
      label: SPLIT_LABEL,
      orientation: 'vertical',
      onToggle: vi.fn(),
      onOrientationChange: vi.fn(),
      ...overrides
    };
  }

  function render(
    userAgent: string,
    toggle: TitleBarSplitToggle | null = splitToggle()
  ): void {
    mockUserAgent(userAgent);
    act(() =>
      root.render(
        <AppTitleBar
          isOverlay={isMacPlatform()}
          panelToggle={{
            panelId: 'notes-panel',
            isPanelCollapsed: false,
            label: chrome.hideSidebar('Ctrl+S'),
            keyShortcuts: 'Control+S',
            onToggle: vi.fn()
          }}
          tabStrip={null}
          splitToggle={toggle}
        />
      )
    );
  }

  function buttonLabels(): (string | null)[] {
    return Array.from(host.querySelectorAll('button'), button =>
      button.getAttribute('aria-label')
    );
  }

  function click(label: string): void {
    const button = host.querySelector<HTMLButtonElement>(
      `button[aria-label="${label}"]`
    );
    expect(button, label).not.toBeNull();
    act(() => button?.click());
  }

  it('draws the window controls on Linux', () => {
    render(USER_AGENTS.linux);

    expect(buttonLabels()).toEqual([
      chrome.hideSidebar('Ctrl+S'),
      chrome.fullscreen,
      chrome.splitHorizontal,
      chrome.splitVertical,
      chrome.minimizeWindow,
      chrome.maximizeWindow,
      chrome.closeWindow
    ]);
    expect(
      host.querySelector('.title-bar')?.hasAttribute('data-tauri-drag-region')
    ).toBe(true);
  });

  it('connects every Linux window control to its window call', () => {
    render(USER_AGENTS.linux);

    for (const [label, action] of [
      [chrome.fullscreen, toggleFullscreenWindow],
      [chrome.minimizeWindow, minimizeWindow],
      [chrome.maximizeWindow, toggleMaximizeWindow],
      [chrome.closeWindow, closeWindow]
    ] as const) {
      expect(action).not.toHaveBeenCalled();
      click(label);
      expect(action).toHaveBeenCalledOnce();
    }
  });

  it('asks for the split orientation the Linux button names', () => {
    const toggle = splitToggle();
    render(USER_AGENTS.linux, toggle);

    click(chrome.splitHorizontal);
    click(chrome.splitVertical);

    expect(vi.mocked(toggle.onOrientationChange).mock.calls).toEqual([
      ['horizontal'],
      ['vertical']
    ]);
    expect(toggle.onToggle).not.toHaveBeenCalled();
  });

  it('keeps the Linux window controls with no tabs open', () => {
    render(USER_AGENTS.linux, null);

    expect(buttonLabels()).toEqual([
      chrome.hideSidebar('Ctrl+S'),
      chrome.minimizeWindow,
      chrome.maximizeWindow,
      chrome.closeWindow
    ]);
  });

  it('leaves the window controls to the native title bar on Windows', () => {
    const toggle = splitToggle();
    render(USER_AGENTS.windows, toggle);

    expect(buttonLabels()).toEqual([chrome.hideSidebar('Ctrl+S'), SPLIT_LABEL]);
    expect(host.querySelector('[data-tauri-drag-region]')).toBeNull();

    click(SPLIT_LABEL);
    expect(toggle.onToggle).toHaveBeenCalledOnce();
  });
});

describe('Tauri window configuration', () => {
  function mainWindowOf<TWindow extends { label: string }>(config: {
    app: { windows: TWindow[] };
  }): TWindow | undefined {
    return config.app.windows.find(({ label }) => label === 'main');
  }

  it('restates the base window on Linux, without native decorations', () => {
    const base = mainWindowOf(baseConfig);
    const linux = mainWindowOf(linuxConfig);

    expect(base).toMatchObject({
      width: 1180,
      height: 760,
      minWidth: 620,
      minHeight: 480,
      transparent: true
    });
    expect(base).not.toHaveProperty('decorations');
    // Tauri replaces the whole `windows` array, so every key must match.
    expect(linux).toEqual({ ...base, decorations: false });
  });
});
