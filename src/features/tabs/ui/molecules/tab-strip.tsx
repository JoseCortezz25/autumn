import { useEffect, useRef } from 'react';
import type { DragEvent, KeyboardEvent, MouseEvent } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import { setNoteDragData } from '@/shared/dnd/note-drag';
import './tab-strip.css';

export interface TabStripTab {
  tabId: string;
  /** Dragging the tab carries this note (drop it on the main area to split). */
  noteId: string;
  title: string;
  /** The focused tab (or pane). */
  isActive: boolean;
  /** Rendered as a pane right now (it has a tab panel). */
  isShown: boolean;
}

export type TabStripEntry =
  | {
      kind: 'tab';
      tab: TabStripTab;
      /** `⌘1`…`⌘9` for the first nine strip entries. */
      shortcutHint: string | null;
      closeLabel: string;
    }
  | {
      kind: 'pair';
      primary: TabStripTab;
      secondary: TabStripTab;
      shortcutHint: string | null;
      /** Accessible name of the chip (both titles). */
      label: string;
    };

export interface TabStripProps {
  label: string;
  entries: ReadonlyArray<TabStripEntry>;
  /** Prefix of the tab/panel element ids (`<prefix>-tab-<id>`). */
  idPrefix: string;
  closeSplitLabel: string;
  /**
   * The strip's empty space drags the window (macOS overlay title bar). Tabs
   * and their controls never do.
   */
  isDragRegion?: boolean;
  onActivate: (tabId: string) => void;
  onClose: (tabId: string) => void;
  onUnsplit: () => void;
}

export function tabElementId(idPrefix: string, tabId: string): string {
  return `${idPrefix}-tab-${tabId}`;
}

export function panelElementId(idPrefix: string, tabId: string): string {
  return `${idPrefix}-panel-${tabId}`;
}

const ROVING_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End']);

/**
 * Browser-like horizontal tabs (notes only). A split pair is one chip with two
 * halves (each half is a tab: clicking it focuses that pane). Arrow keys move
 * focus between tabs (roving tabindex); Enter/Space activate; Delete closes.
 * When no tab is active (Home), the first tab takes the tab stop. Tabs can be
 * dragged onto the main area to open their note in a split pane.
 */
export function TabStrip({
  label,
  entries,
  idPrefix,
  closeSplitLabel,
  isDragRegion = false,
  onActivate,
  onClose,
  onUnsplit
}: TabStripProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const allTabs = entries.flatMap(entry =>
    entry.kind === 'tab' ? [entry.tab] : [entry.primary, entry.secondary]
  );
  const activeTabId = allTabs.find(tab => tab.isActive)?.tabId ?? null;
  const tabStopId = activeTabId ?? allTabs[0]?.tabId ?? null;
  const dragRegion = isDragRegion ? { 'data-tauri-drag-region': '' } : {};

  // Keep the active tab visible when the strip overflows.
  useEffect(() => {
    if (!activeTabId) {
      return;
    }
    const element = document.getElementById(
      tabElementId(idPrefix, activeTabId)
    );
    element?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeTabId, idPrefix]);

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const tabId = event.currentTarget.dataset.tabId;
    if (!tabId) {
      return;
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      onClose(tabId);
      return;
    }
    if (!ROVING_KEYS.has(event.key)) {
      return;
    }
    const tabs = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? []
    );
    const index = tabs.indexOf(event.currentTarget);
    if (index < 0 || tabs.length === 0) {
      return;
    }
    event.preventDefault();
    const nextIndex =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? tabs.length - 1
          : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) %
            tabs.length;
    tabs[nextIndex]?.focus();
  }

  function handleAuxClick(event: MouseEvent<HTMLElement>, tabId: string) {
    // Middle click closes, like a browser tab.
    if (event.button === 1) {
      event.preventDefault();
      onClose(tabId);
    }
  }

  function renderTabButton(
    tab: TabStripTab,
    className: string,
    hint: string | null
  ) {
    return (
      <button
        type="button"
        role="tab"
        id={tabElementId(idPrefix, tab.tabId)}
        data-tab-id={tab.tabId}
        aria-selected={tab.isActive}
        aria-controls={
          tab.isShown ? panelElementId(idPrefix, tab.tabId) : undefined
        }
        tabIndex={tab.tabId === tabStopId ? 0 : -1}
        className={className}
        title={tab.title}
        onClick={() => onActivate(tab.tabId)}
        onKeyDown={handleKeyDown}
        onAuxClick={event => handleAuxClick(event, tab.tabId)}
        draggable
        onDragStart={(event: DragEvent<HTMLButtonElement>) =>
          setNoteDragData(event.dataTransfer, tab.noteId)
        }
      >
        <span className="tab-strip__title">{tab.title}</span>
        {hint ? <kbd className="tab-strip__kbd">{hint}</kbd> : null}
      </button>
    );
  }

  function renderEntry(entry: TabStripEntry) {
    if (entry.kind === 'tab') {
      const { tab } = entry;
      const classes = ['tab-strip__tab'];
      if (tab.isActive) {
        classes.push('tab-strip__tab--active');
      }
      return (
        <div key={tab.tabId} className={classes.join(' ')} role="presentation">
          {renderTabButton(tab, 'tab-strip__button', entry.shortcutHint)}
          <button
            type="button"
            className="tab-strip__close"
            aria-label={entry.closeLabel}
            title={entry.closeLabel}
            tabIndex={-1}
            onClick={() => onClose(tab.tabId)}
          >
            <Icon name="close" size={12} />
          </button>
        </div>
      );
    }
    const isActive = entry.primary.isActive || entry.secondary.isActive;
    const classes = ['tab-strip__tab', 'tab-strip__tab--pair'];
    if (isActive) {
      classes.push('tab-strip__tab--active');
    }
    return (
      <div
        key={`${entry.primary.tabId}+${entry.secondary.tabId}`}
        className={classes.join(' ')}
        role="group"
        aria-label={entry.label}
      >
        {renderTabButton(
          entry.primary,
          entry.primary.isActive
            ? 'tab-strip__button tab-strip__half tab-strip__half--focused'
            : 'tab-strip__button tab-strip__half',
          null
        )}
        <span className="tab-strip__seam" aria-hidden="true" />
        {renderTabButton(
          entry.secondary,
          entry.secondary.isActive
            ? 'tab-strip__button tab-strip__half tab-strip__half--focused'
            : 'tab-strip__button tab-strip__half',
          entry.shortcutHint
        )}
        <button
          type="button"
          className="tab-strip__close"
          aria-label={closeSplitLabel}
          title={closeSplitLabel}
          tabIndex={-1}
          onClick={onUnsplit}
        >
          <Icon name="unsplit" size={12} />
        </button>
      </div>
    );
  }

  return (
    <div className="tab-strip" {...dragRegion}>
      <div
        ref={listRef}
        className="tab-strip__list"
        role="tablist"
        aria-label={label}
        aria-orientation="horizontal"
        {...dragRegion}
      >
        {entries.map(renderEntry)}
      </div>
    </div>
  );
}
