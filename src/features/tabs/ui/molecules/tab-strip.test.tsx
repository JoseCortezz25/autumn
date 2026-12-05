import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TabStrip } from './tab-strip';
import type { TabStripTab } from './tab-strip';

describe('TabStrip', () => {
  it('marks the empty tab strip as a drag region without marking tab buttons', () => {
    const markup = renderToStaticMarkup(
      <TabStrip
        label="Open notes"
        idPrefix="tabs"
        closeSplitLabel="Unsplit"
        reorderHint="Move"
        isDragRegion
        entries={[
          {
            kind: 'tab',
            tab: {
              tabId: 'one',
              noteId: 'one',
              title: 'First',
              isActive: true,
              isShown: true
            },
            shortcutHint: null,
            closeLabel: 'Close First'
          }
        ]}
        onActivate={() => undefined}
        onClose={() => undefined}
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
      isShown: true
    };
    const secondary: TabStripTab = {
      tabId: 'two',
      noteId: 'two',
      title: 'Second',
      isActive: false,
      isShown: true
    };
    const markup = renderToStaticMarkup(
      <TabStrip
        label="Open notes"
        idPrefix="tabs"
        closeSplitLabel="Unsplit"
        reorderHint="Move with keyboard"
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
});
