import { useEffect, useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent, MouseEvent } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import { NoteIconGlyph } from '@/features/notes';
import { setNoteDragData } from '@/shared/dnd/note-drag';
import './tab-strip.css';

const TAB_DRAG_MIME = 'application/x-autumn-tab';
type DropPosition = 'before' | 'after' | 'pair';

export interface TabStripTab {
  tabId: string;
  /** Dragging the tab carries this note (drop it on the main area to split). */
  noteId: string;
  title: string;
  icon?: string | null;
  iconColor?: string | null;
  /** The focused tab (or pane). */
  isActive: boolean;
  /** Rendered as a pane right now (it has a tab panel). */
  isShown: boolean;
  /** Temporary tab: the next note opened with a single click replaces it. */
  isPreview: boolean;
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
      primaryShortcutHint: string | null;
      secondaryShortcutHint: string | null;
      /** Accessible name of the chip (both titles). */
      label: string;
      primaryCloseLabel: string;
      secondaryCloseLabel: string;
    };

export interface TabStripProps {
  label: string;
  entries: ReadonlyArray<TabStripEntry>;
  /** Prefix of the tab/panel element ids (`<prefix>-tab-<id>`). */
  idPrefix: string;
  closeSplitLabel: string;
  reorderHint: string;
  /** Read before `reorderHint` on the preview tab, whose title is italic. */
  previewHint: string;
  /**
   * The strip's empty space drags the window (macOS overlay title bar). Tabs
   * and their controls never do.
   */
  isDragRegion?: boolean;
  onActivate: (tabId: string) => void;
  onClose: (tabId: string) => void;
  /** Double click on a tab: a preview tab becomes a kept one. */
  onKeep: (tabId: string) => void;
  onUnsplit: (tabId: string) => void;
  onPair: (sourceTabId: string, targetTabId: string) => void;
  onReorder: (
    sourceTabId: string,
    targetTabId: string,
    position: 'before' | 'after'
  ) => void;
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
 * When no tab is active (Home), the first tab takes the tab stop. The preview
 * tab has an italic title; a double click keeps it. Tabs can be dragged onto
 * the main area to open their note in a split pane.
 */
export function TabStrip({
  label,
  entries,
  idPrefix,
  closeSplitLabel,
  reorderHint,
  previewHint,
  isDragRegion = false,
  onActivate,
  onClose,
  onKeep,
  onUnsplit,
  onPair,
  onReorder
}: TabStripProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const [dropTarget, setDropTarget] = useState<{
    tabId: string;
    position: DropPosition;
  } | null>(null);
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
    if (
      event.altKey &&
      event.shiftKey &&
      (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
    ) {
      const index = entries.findIndex(entry =>
        entry.kind === 'tab'
          ? entry.tab.tabId === tabId
          : entry.primary.tabId === tabId || entry.secondary.tabId === tabId
      );
      const adjacent = entries[index + (event.key === 'ArrowLeft' ? -1 : 1)];
      if (adjacent) {
        event.preventDefault();
        onReorder(
          tabId,
          adjacent.kind === 'tab' ? adjacent.tab.tabId : adjacent.primary.tabId,
          event.key === 'ArrowLeft' ? 'before' : 'after'
        );
      }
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

  function dropPosition(event: DragEvent<HTMLDivElement>): DropPosition {
    const rect = event.currentTarget.getBoundingClientRect();
    const fraction = (event.clientX - rect.left) / rect.width;
    return fraction < 0.25 ? 'before' : fraction > 0.75 ? 'after' : 'pair';
  }

  function dropHandlers(tabId: string) {
    return {
      onDragOver: (event: DragEvent<HTMLDivElement>) => {
        if (!Array.from(event.dataTransfer.types).includes(TAB_DRAG_MIME))
          return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        const position = dropPosition(event);
        const target =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>('[data-tab-id]')?.dataset.tabId
            : undefined;
        const nextTabId = position === 'pair' ? (target ?? tabId) : tabId;
        setDropTarget(current =>
          current?.tabId === nextTabId && current.position === position
            ? current
            : { tabId: nextTabId, position }
        );
      },
      onDragLeave: (event: DragEvent<HTMLDivElement>) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        )
          setDropTarget(null);
      },
      onDrop: (event: DragEvent<HTMLDivElement>) => {
        if (!Array.from(event.dataTransfer.types).includes(TAB_DRAG_MIME))
          return;
        event.preventDefault();
        event.stopPropagation();
        const source = event.dataTransfer.getData(TAB_DRAG_MIME);
        const position = dropPosition(event);
        const target =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>('[data-tab-id]')?.dataset.tabId
            : undefined;
        const targetTabId = position === 'pair' ? (target ?? tabId) : tabId;
        setDropTarget(null);
        if (!source) return;
        if (position === 'pair') onPair(source, targetTabId);
        else onReorder(source, targetTabId, position);
      }
    };
  }

  function dropClass(tabIds: string[]): string {
    return dropTarget && tabIds.includes(dropTarget.tabId)
      ? ` tab-strip__tab--drop-${dropTarget.position}`
      : '';
  }

  function renderTabButton(
    tab: TabStripTab,
    className: string,
    hint: string | null
  ) {
    const description = tab.isPreview
      ? `${previewHint} ${reorderHint}`
      : reorderHint;
    return (
      <button
        type="button"
        role="tab"
        id={tabElementId(idPrefix, tab.tabId)}
        data-tab-id={tab.tabId}
        aria-selected={tab.isActive}
        aria-description={description}
        aria-controls={
          tab.isShown ? panelElementId(idPrefix, tab.tabId) : undefined
        }
        tabIndex={tab.tabId === tabStopId ? 0 : -1}
        className={
          tab.isPreview ? `${className} tab-strip__button--preview` : className
        }
        title={tab.title}
        onClick={() => onActivate(tab.tabId)}
        onDoubleClick={() => onKeep(tab.tabId)}
        onKeyDown={handleKeyDown}
        onAuxClick={event => handleAuxClick(event, tab.tabId)}
        draggable
        onDragStart={(event: DragEvent<HTMLButtonElement>) => {
          setNoteDragData(event.dataTransfer, tab.noteId);
          event.dataTransfer.setData(TAB_DRAG_MIME, tab.tabId);
        }}
        onDragEnd={() => setDropTarget(null)}
      >
        <NoteIconGlyph
          icon={tab.icon}
          color={tab.iconColor}
          size={14}
          className="tab-strip__icon"
        />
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
        <div
          key={tab.tabId}
          className={classes.join(' ') + dropClass([tab.tabId])}
          role="presentation"
          {...dropHandlers(tab.tabId)}
        >
          {renderTabButton(tab, 'tab-strip__button', entry.shortcutHint)}
          <button
            type="button"
            className="tab-strip__close"
            aria-label={entry.closeLabel}
            title={entry.closeLabel}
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
        className={
          classes.join(' ') +
          dropClass([entry.primary.tabId, entry.secondary.tabId])
        }
        role="group"
        aria-label={entry.label}
        {...dropHandlers(entry.primary.tabId)}
      >
        {renderTabButton(
          entry.primary,
          entry.primary.isActive
            ? 'tab-strip__button tab-strip__half tab-strip__half--focused'
            : 'tab-strip__button tab-strip__half',
          entry.primaryShortcutHint
        )}
        <button
          type="button"
          className="tab-strip__close tab-strip__half-close"
          aria-label={entry.primaryCloseLabel}
          title={entry.primaryCloseLabel}
          onClick={() => onClose(entry.primary.tabId)}
        >
          <Icon name="close" size={12} />
        </button>
        <span className="tab-strip__seam" aria-hidden="true" />
        {renderTabButton(
          entry.secondary,
          entry.secondary.isActive
            ? 'tab-strip__button tab-strip__half tab-strip__half--focused'
            : 'tab-strip__button tab-strip__half',
          entry.secondaryShortcutHint
        )}
        <button
          type="button"
          className="tab-strip__close tab-strip__half-close"
          aria-label={entry.secondaryCloseLabel}
          title={entry.secondaryCloseLabel}
          onClick={() => onClose(entry.secondary.tabId)}
        >
          <Icon name="close" size={12} />
        </button>
        <button
          type="button"
          className="tab-strip__close"
          aria-label={closeSplitLabel}
          title={closeSplitLabel}
          onClick={() => onUnsplit(entry.primary.tabId)}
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
