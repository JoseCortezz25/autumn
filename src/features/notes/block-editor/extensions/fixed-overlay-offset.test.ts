// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  caretIn,
  destroyTestEditors,
  fixedOriginAt,
  nextFrame,
  openTestEditor,
  setRect
} from '../block-editor-test-harness';
import {
  FIXED_OVERLAY_PROBE_CLASS,
  createFixedOverlayProbe
} from './fixed-overlay-offset';
import { BLOCK_LINK_FIELD_HOST_CLASS, startLinkEdit } from './link-field';
import { BLOCK_TOOLBAR_HOST_CLASS } from './selection-toolbar';
import { SuggestionMenu } from './suggestion-menu';

afterEach(() => {
  destroyTestEditors();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('createFixedOverlayProbe', () => {
  it('measures where fixed coordinates start', () => {
    const container = document.createElement('div');
    document.body.append(container);
    const probe = createFixedOverlayProbe(container);
    expect(probe.offset()).toEqual({ top: 0, left: 0 });
    const element = container.querySelector(`.${FIXED_OVERLAY_PROBE_CLASS}`);
    if (!element) {
      throw new Error('No probe');
    }
    setRect(element, { top: 40, bottom: 40, left: 272, right: 272 });
    expect(probe.offset()).toEqual({ top: 40, left: 272 });
  });

  it('adds one invisible element, kept between measures and removed at the end', () => {
    const container = document.createElement('div');
    const probe = createFixedOverlayProbe(container);
    probe.offset();
    probe.offset();
    expect(container.children).toHaveLength(1);
    const element = container.firstElementChild as HTMLElement;
    expect(element.getAttribute('aria-hidden')).toBe('true');
    expect(element.style.position).toBe('fixed');
    expect(element.style.visibility).toBe('hidden');
    expect(element.style.pointerEvents).toBe('none');
    probe.destroy();
    expect(container.children).toHaveLength(0);
  });

  it('leaves no probe behind when the editor closes', () => {
    const editor = openTestEditor('One\n');
    const { parentElement } = editor.view.dom;
    const probes = () =>
      parentElement?.querySelectorAll(`.${FIXED_OVERLAY_PROBE_CLASS}`).length;
    expect(probes()).toBeGreaterThan(0);
    destroyTestEditors();
    expect(probes()).toBe(0);
  });
});

describe('overlays when an ancestor is the origin of fixed coordinates', () => {
  const coords = { top: 300, bottom: 320, left: 400, right: 400 };

  it('shifts the selection toolbar back', async () => {
    const editor = openTestEditor('One two\n');
    vi.spyOn(editor.view, 'coordsAtPos').mockReturnValue(coords);
    fixedOriginAt(editor, { top: 40, left: 272 });
    editor.view.focus();
    editor.commands.setTextSelection({ from: 1, to: 4 });
    await nextFrame();
    const host = editor.view.dom.parentElement?.querySelector<HTMLElement>(
      `.${BLOCK_TOOLBAR_HOST_CLASS}`
    );
    expect(host?.hidden).toBe(false);
    expect(host?.style.top).toBe(`${300 - 8 - 40}px`);
    expect(host?.style.left).toBe(`${400 - 272}px`);
  });

  it('shifts the link field back', () => {
    const editor = openTestEditor('One two\n');
    vi.spyOn(editor.view, 'coordsAtPos').mockReturnValue(coords);
    fixedOriginAt(editor, { top: 40, left: 272 });
    caretIn(editor, 'One', 1);
    startLinkEdit(editor, 'url');
    const host = editor.view.dom.parentElement?.querySelector<HTMLElement>(
      `.${BLOCK_LINK_FIELD_HOST_CLASS}`
    );
    expect(host?.hidden).toBe(false);
    expect(host?.style.top).toBe(`${320 + 4 - 40}px`);
    expect(host?.style.left).toBe(`${400 - 272}px`);
  });

  it('shifts the suggestion menu back', () => {
    const editor = openTestEditor('One two\n');
    vi.spyOn(editor.view, 'coordsAtPos').mockReturnValue(coords);
    const parent = editor.view.dom.parentElement;
    const probeCount = () =>
      parent?.querySelectorAll(`.${FIXED_OVERLAY_PROBE_CLASS}`).length ?? 0;
    const beforeProbes = probeCount();
    const menu = new SuggestionMenu(editor.view, () => undefined);
    expect(probeCount()).toBe(beforeProbes + 1);
    fixedOriginAt(editor, { top: 40, left: 272 });
    menu.show([{ label: 'Alpha' }], 0, 1);
    expect(menu.isVisible).toBe(true);
    expect(menu.dom.style.top).toBe(`${320 + 3 - 40}px`);
    expect(menu.dom.style.left).toBe(`${400 - 272}px`);
    menu.destroy();
    expect(menu.dom.isConnected).toBe(false);
    expect(probeCount()).toBe(beforeProbes);
  });
});
