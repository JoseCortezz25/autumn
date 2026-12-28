// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { themeMessages } from '../../messages';
import { SettingsDialog } from './settings-dialog';
import type { SettingsDialogProps } from './settings-dialog';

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

function render(overrides: Partial<SettingsDialogProps> = {}) {
  const props: SettingsDialogProps = {
    isOpen: true,
    editorMode: 'toggle',
    onEditorModeChange: vi.fn(),
    isVimModeEnabled: false,
    onVimModeChange: vi.fn(),
    isCallDetectionEnabled: false,
    onCallDetectionChange: vi.fn(),
    isTransparencyEnabled: true,
    onTransparencyChange: vi.fn(),
    transparencyIntensity: 'subtle',
    onTransparencyIntensityChange: vi.fn(),
    isExporting: false,
    onExportAll: vi.fn(),
    onExportAllPdf: vi.fn(),
    shortcuts: [],
    statsPanel: <div />,
    mcpPanel: <div />,
    onClose: vi.fn(),
    ...overrides
  };
  host = document.createElement('div');
  document.body.append(host);
  const currentRoot = createRoot(host);
  root = currentRoot;
  act(() => {
    currentRoot.render(<SettingsDialog {...props} />);
  });

  const transparencyCheckbox = Array.from(
    host.querySelectorAll<HTMLLabelElement>('label.settings-dialog__check')
  )
    .find(label =>
      label.textContent?.includes(themeMessages.settings.transparencyToggle)
    )
    ?.querySelector<HTMLInputElement>('input[type="checkbox"]');

  const intensityGroup = host.querySelector<HTMLElement>(
    `[role="radiogroup"][aria-label="${themeMessages.settings.transparencyIntensityLabel}"]`
  );
  const intensityRadios = Array.from(
    intensityGroup?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? []
  );

  return { props, transparencyCheckbox, intensityRadios };
}

describe('SettingsDialog transparency controls', () => {
  it('toggles transparency enabled state and updates intensity when enabled', () => {
    const { props, transparencyCheckbox, intensityRadios } = render({
      isTransparencyEnabled: true,
      transparencyIntensity: 'subtle'
    });

    expect(transparencyCheckbox?.checked).toBe(true);
    expect(intensityRadios).toHaveLength(3);
    expect(intensityRadios.every(radio => !radio.disabled)).toBe(true);

    act(() => transparencyCheckbox?.click());
    expect(props.onTransparencyChange).toHaveBeenCalledWith(false);

    act(() => intensityRadios[2]?.click());
    expect(props.onTransparencyIntensityChange).toHaveBeenCalledWith('strong');
  });

  it('disables the intensity control while transparency is turned off', () => {
    const { props, transparencyCheckbox, intensityRadios } = render({
      isTransparencyEnabled: false,
      transparencyIntensity: 'balanced'
    });

    expect(transparencyCheckbox?.checked).toBe(false);
    expect(intensityRadios).toHaveLength(3);
    expect(intensityRadios.every(radio => radio.disabled)).toBe(true);

    act(() => intensityRadios[0]?.click());
    expect(props.onTransparencyIntensityChange).not.toHaveBeenCalled();

    act(() => transparencyCheckbox?.click());
    expect(props.onTransparencyChange).toHaveBeenCalledWith(true);
  });

  it('hides the transparency section when showTransparency is false', () => {
    const { transparencyCheckbox, intensityRadios } = render({
      showTransparency: false
    });

    expect(transparencyCheckbox).toBeUndefined();
    expect(intensityRadios).toHaveLength(0);
  });

  it('switches to the About section and renders aboutPanel', () => {
    render({
      aboutPanel: <div>About Autumn v0.4.1</div>
    });

    const aboutTab = Array.from(
      host?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? []
    ).find(tab =>
      tab.textContent?.includes(themeMessages.settings.sections.about)
    );
    expect(aboutTab).toBeDefined();

    act(() => aboutTab?.click());
    expect(aboutTab?.getAttribute('aria-selected')).toBe('true');
    expect(host?.textContent).toContain('About Autumn v0.4.1');
  });
});
