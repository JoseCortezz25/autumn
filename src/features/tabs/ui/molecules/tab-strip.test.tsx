// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { TabStrip } from './tab-strip';
import type { TabStripTab } from './tab-strip';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('TabStrip', () => {
  it('marks the empty tab strip as a drag region without marking tab buttons', () => {
    const markup = renderToStaticMarkup(
      <TabStrip
        label="Open notes"
        idPrefix="tabs"
        closeSplitLabel="Unsplit"
        reorderHint="Move"
        previewHint="Preview"
        isDragRegion
        entries={[
          {
            kind: 'tab',
            tab: {
              tabId: 'one',
              noteId: 'one',
              title: 'First',
              isActive: true,
              isShown: true,
              isPreview: false
            },
            shortcutHint: null,
            closeLabel: 'Close First'
          }
        ]}
        onActivate={() => undefined}
        onClose={() => undefined}
        onKeep={() => undefined}
        onUnsplit={() => undefined}
        onPair={() => undefined}
        onReorder={() => undefined}
      />
    );
    expect(markup).toContain('class="tab-strip__list" role="tablist"');
    expect(markup).toContain('data-tauri-drag-region');
    expect(markup).not.toMatch(/<button[^>]*data-tauri-drag-region/);
  });

  it('provides separate close controls for both notes in a split', () => {
    const primary: TabStripTab = {
      tabId: 'one',
      noteId: 'one',
      title: 'First',
      isActive: true,
      isShown: true,
      isPreview: false
    };
    const secondary: TabStripTab = {
      tabId: 'two',
      noteId: 'two',
      title: 'Second',
      isActive: false,
      isShown: true,
      isPreview: false
    };
    const markup = renderToStaticMarkup(
      <TabStrip
        label="Open notes"
        idPrefix="tabs"
        closeSplitLabel="Unsplit"
        reorderHint="Move with keyboard"
        previewHint="Preview"
        entries={[
          {
            kind: 'pair',
            primary,
            secondary,
            primaryShortcutHint: 'Ctrl+1',
            secondaryShortcutHint: 'Ctrl+2',
            label: 'Split',
            primaryCloseLabel: 'Close First',
            secondaryCloseLabel: 'Close Second'
          }
        ]}
        onActivate={() => undefined}
        onClose={() => undefined}
        onKeep={() => undefined}
        onUnsplit={() => undefined}
        onPair={() => undefined}
        onReorder={() => undefined}
      />
    );

    expect(markup).toContain('aria-label="Close First"');
    expect(markup).toContain('aria-label="Close Second"');
    expect(markup).toContain('aria-label="Unsplit"');
    expect(markup).toContain('Ctrl+1');
    expect(markup).toContain('Ctrl+2');
  });

  it('marks the preview tab and keeps a tab on double click', () => {
    const onKeep = vi.fn();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    act(() =>
      root.render(
        <TabStrip
          label="Open notes"
          idPrefix="tabs"
          closeSplitLabel="Unsplit"
          reorderHint="Move with keyboard."
          previewHint="Replaced by the next note."
          entries={['Kept', 'Preview'].map(title => ({
            kind: 'tab',
            tab: {
              tabId: title.toLowerCase(),
              noteId: title,
              title,
              isActive: title === 'Preview',
              isShown: title === 'Preview',
              isPreview: title === 'Preview'
            },
            shortcutHint: null,
            closeLabel: `Close ${title}`
          }))}
          onActivate={() => undefined}
          onClose={() => undefined}
          onKeep={onKeep}
          onUnsplit={() => undefined}
          onPair={() => undefined}
          onReorder={() => undefined}
        />
      )
    );
    const [kept, preview] = Array.from(
      host.querySelectorAll<HTMLButtonElement>('[role="tab"]')
    );

    expect(kept.classList).not.toContain('tab-strip__button--preview');
    expect(kept.getAttribute('aria-description')).toBe('Move with keyboard.');
    expect(preview.classList).toContain('tab-strip__button--preview');
    expect(preview.getAttribute('aria-description')).toBe(
      'Replaced by the next note. Move with keyboard.'
    );
    // The accessible name stays the note title.
    expect(preview.textContent).toBe('Preview');
    expect(preview.hasAttribute('aria-label')).toBe(false);

    act(() => preview.click());
    expect(onKeep).not.toHaveBeenCalled();
    act(() => {
      preview.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(onKeep).toHaveBeenCalledExactlyOnceWith('preview');

    act(() => root.unmount());
    host.remove();
  });
});
