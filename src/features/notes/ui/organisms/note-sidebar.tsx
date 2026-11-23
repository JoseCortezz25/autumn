import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { DragEvent, RefObject } from 'react';
import type { NotePlacement, NoteSummaryDto } from '../../api/note.contracts';
import type { NoteListStatus } from '../../hooks/use-note-list';
import {
  UNGROUPED_SECTION_KEY,
  buildNoteSections,
  sectionKeyOfNote,
  sortGroupsByPosition
} from '../../model/note-sections';
import type { NoteSection, SectionGroup } from '../../model/note-sections';
import {
  buildNoteTree,
  findNotePath,
  revealTargetId
} from '../../model/note-tree';
import type { NoteTreeNode } from '../../model/note-tree';
import { formatNoteTimestamp } from '../../model/format-timestamp';
import {
  adjacentReorder,
  isReorderNoOp,
  placementFromPointer
} from '../../model/note-order';
import type { NoteReorder } from '../../model/note-order';
import { selectRecentNotes } from '../../model/recent-notes';
import type { NoteOpenTimes } from '../../model/recent-notes';
import { selectPinnedNotes } from '../../model/pinned-notes';
import { limitGroupRoots } from '../../model/group-note-limit';
import type { HintedNote } from '../../model/note-location-hint';
import { SIDEBAR_SECTION_STORAGE_KEYS } from '../../model/sidebar-section-collapse';
import { useSectionCollapse } from '../../hooks/use-section-collapse';
import type { SectionCollapse } from '../../hooks/use-section-collapse';
import { noteMessages } from '../../messages';
import { NoteListItem } from '../molecules/note-list-item';
import { NOTE_KINDS } from '../../api/note.contracts';
import type {
  NoteListItemChildToggle,
  NoteListItemDropTarget
} from '../molecules/note-list-item';
import { SectionHeader } from '../molecules/section-header';
import { SidebarAction } from '../molecules/sidebar-action';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { Icon } from '@/shared/ui/atoms/icon';
import { TextInput } from '@/shared/ui/atoms/text-input';
import { Button } from '@/shared/ui/atoms/button';
import type { MenuEntry } from '@/shared/ui/molecules/menu-popover';
import { sharedMessages } from '@/shared/i18n/messages';
import { carriesNoteDrag, readNoteDragData } from '@/shared/dnd/note-drag';
import './note-sidebar.css';

const messages = noteMessages.sidebar;

export interface NoteSidebarProps {
  notes: ReadonlyArray<NoteSummaryDto>;
  groups: ReadonlyArray<SectionGroup>;
  query: string;
  isSearching: boolean;
  status: NoteListStatus;
  selectedNoteId: string | null;
  /** When each note was last opened here: ranks the Recent section. */
  noteOpenTimes: NoteOpenTimes;
  searchInputRef?: RefObject<HTMLInputElement | null>;
  /**
   * The filter input is revealed (⇧⌘F). It also stays visible while a query is
   * set; Escape on an empty query or leaving it empty hides it again.
   */
  isSearchOpen: boolean;
  /** Tooltip of the header magnifier that reveals/hides the filter. */
  searchToggleLabel: string;
  /** `aria-keyshortcuts` of the magnifier (Cmd/Ctrl+Shift+F). */
  searchKeyShortcuts: string;
  /** Tooltip of the app name button (it goes Home). */
  homeLabel: string;
  /** Accessible name of the app name button. */
  homeBrandLabel: string;
  homeKeyShortcuts: string;
  onGoHome: () => void;
  /** Tooltip of the "New note" row (with its shortcut). */
  newNoteLabel: string;
  newMeetingLabel: string;
  /** Formatted "New note" shortcut shown on hover (`⌘N`). */
  newNoteShortcut: string;
  newNoteKeyShortcuts: string;
  /**
   * A note to reveal once it is listed: its group is expanded and it is
   * scrolled into view (set after creating a note).
   */
  revealNoteId: string | null;
  onSearchOpenChange: (isOpen: boolean) => void;
  onQueryChange: (query: string) => void;
  onRetry: () => void;
  onSelectNote: (noteId: string) => void;
  /** Double click or Cmd/Ctrl+click on a note: open it in its own tab. */
  onOpenNoteInNewTab: (noteId: string) => void;
  /** Creates a page under the given note and opens it. */
  onCreateSubpage: (parentId: string) => void;
  /** Header "New note": the shell picks the group (the open note's). */
  onNewNote: () => void;
  onNewMeeting: () => void;
  /** New note in a specific group (`null`: ungrouped). */
  onCreateNote: (groupId: string | null) => void;
  onCreateGroup: () => void;
  onRenameGroup: (groupId: string) => void;
  onDeleteGroup: (groupId: string) => void;
  onDeleteNote: (noteId: string) => void;
  /** Pins the note to the Pinned section (stored with the note). */
  onPinNote: (noteId: string) => void;
  onUnpinNote: (noteId: string) => void;
  onMoveNote: (noteId: string, groupId: string | null) => void;
  /**
   * Places a top-level note before/after another top-level note (dropped on
   * its row, or "Move up/down"), moving it to that note's group if needed.
   */
  onReorderNote: (
    noteId: string,
    anchorNoteId: string,
    placement: NotePlacement
  ) => void;
  /** Makes an ordinary child page top-level (it keeps its group). */
  onMoveNoteToTopLevel: (noteId: string, expectedVersion: number) => void;
  onExportNote: (noteId: string) => void;
  onExportNotePdf: (noteId: string) => void;
  onExportGroup: (groupId: string) => void;
  onExportGroupPdf: (groupId: string) => void;
}

function sectionGroupId(section: NoteSection): string | null {
  return section.kind === 'group' ? section.group.id : null;
}

/** `ids` removed from `previous`; the same set when none of them is in it. */
function withoutIds(
  previous: ReadonlySet<string>,
  ids: ReadonlyArray<string>
): ReadonlySet<string> {
  if (!ids.some(id => previous.has(id))) {
    return previous;
  }
  const next = new Set(previous);
  for (const id of ids) {
    next.delete(id);
  }
  return next;
}

export function NoteSidebar({
  notes,
  groups,
  query,
  isSearching,
  status,
  selectedNoteId,
  noteOpenTimes,
  searchInputRef,
  isSearchOpen,
  searchToggleLabel,
  searchKeyShortcuts,
  homeLabel,
  homeBrandLabel,
  homeKeyShortcuts,
  onGoHome,
  newNoteLabel,
  newMeetingLabel,
  newNoteShortcut,
  newNoteKeyShortcuts,
  revealNoteId,
  onSearchOpenChange,
  onQueryChange,
  onRetry,
  onSelectNote,
  onOpenNoteInNewTab,
  onCreateSubpage,
  onNewNote,
  onNewMeeting,
  onCreateNote,
  onCreateGroup,
  onRenameGroup,
  onDeleteGroup,
  onDeleteNote,
  onPinNote,
  onUnpinNote,
  onMoveNote,
  onReorderNote,
  onMoveNoteToTopLevel,
  onExportNote,
  onExportNotePdf,
  onExportGroup,
  onExportGroupPdf
}: NoteSidebarProps) {
  const [collapsedKeys, setCollapsedKeys] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  /** Groups showing all their notes ("Show more"); every group starts limited. */
  const [expandedKeys, setExpandedKeys] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  /** Child pages that the user hid (every page starts expanded). */
  const [collapsedNoteIds, setCollapsedNoteIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
  /** Row a dragged note would be placed next to (manual order). */
  const [rowDrop, setRowDrop] = useState<NoteReorder | null>(null);
  const pinnedSection = useSectionCollapse(SIDEBAR_SECTION_STORAGE_KEYS.pinned);
  const recentSection = useSectionCollapse(SIDEBAR_SECTION_STORAGE_KEYS.recent);
  const contentRef = useRef<HTMLDivElement>(null);
  const revealedNoteIdRef = useRef<string | null>(null);
  /** Where focus was before the filter took it (restored when it hides). */
  const focusBeforeSearchRef = useRef<HTMLElement | null>(null);
  const isSearchVisible = isSearchOpen || query !== '';
  const searchId = useId();
  const sectionListIdPrefix = useId();
  const now = Date.now();
  const orderedGroups = sortGroupsByPosition(groups);
  // Database rows are not listed: they live in their database table.
  const searchResults = notes.filter(note => note.databaseId === null);
  const tree = useMemo(() => buildNoteTree(notes), [notes]);
  const treeNodesById = useMemo(
    () => new Map(tree.map(node => [node.note.id, node])),
    [tree]
  );
  const topLevelNotes = useMemo(() => tree.map(node => node.note), [tree]);

  /** Ids from a top-level note down to the listed note that shows the selection. */
  const selectedPath = useMemo(() => {
    const targetId = selectedNoteId
      ? revealTargetId(notes, selectedNoteId)
      : null;
    return targetId ? findNotePath(tree, targetId) : null;
  }, [notes, selectedNoteId, tree]);
  /** Stays listed in a limited group, so the open note never disappears. */
  const selectedRootId = selectedPath ? selectedPath[0] : null;

  // Opening a note keeps its ancestors expanded (the note itself is visible
  // once they are). Runs only when the selection's ancestry changes, so a
  // child the user hid stays hidden while the note stays selected.
  const selectedAncestorKey = selectedPath
    ? selectedPath.slice(0, -1).join(',')
    : '';

  useEffect(() => {
    if (selectedAncestorKey === '') {
      return;
    }
    const ancestorIds = selectedAncestorKey.split(',');
    setCollapsedNoteIds(previous => withoutIds(previous, ancestorIds));
  }, [selectedAncestorKey]);

  // Reveal a just-created note once it shows up in the list: expand its
  // ancestors and its group (if collapsed) and scroll it into view. Runs once
  // per note.
  const revealTarget = revealNoteId
    ? revealTargetId(notes, revealNoteId)
    : null;
  const revealPath = revealTarget ? findNotePath(tree, revealTarget) : null;
  const revealRootNote = revealPath
    ? treeNodesById.get(revealPath[0])?.note
    : undefined;
  const revealSectionKey = revealRootNote
    ? sectionKeyOfNote(revealRootNote, groups)
    : null;
  const revealAncestorKey = revealPath ? revealPath.slice(0, -1).join(',') : '';
  useEffect(() => {
    if (
      !revealNoteId ||
      revealSectionKey === null ||
      revealedNoteIdRef.current === revealNoteId
    ) {
      return;
    }
    revealedNoteIdRef.current = revealNoteId;
    setCollapsedKeys(previous => {
      if (!previous.has(revealSectionKey)) {
        return previous;
      }
      const next = new Set(previous);
      next.delete(revealSectionKey);
      return next;
    });
    if (revealAncestorKey !== '') {
      setCollapsedNoteIds(previous =>
        withoutIds(previous, revealAncestorKey.split(','))
      );
    }
    const frame = requestAnimationFrame(() => {
      // Its row in the tree, not a copy in Pinned or Recent.
      contentRef.current
        ?.querySelector(
          `.sidebar__section:not(.sidebar__section--shortcuts) [data-note-id="${CSS.escape(revealNoteId)}"]`
        )
        ?.scrollIntoView({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [revealNoteId, revealSectionKey, revealAncestorKey]);

  function toggleNote(noteId: string) {
    setCollapsedNoteIds(previous => {
      const next = new Set(previous);
      if (next.has(noteId)) {
        next.delete(noteId);
      } else {
        next.add(noteId);
      }
      return next;
    });
  }

  function toggleSection(key: string) {
    setCollapsedKeys(previous => {
      const next = new Set(previous);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  function toggleSectionLimit(key: string) {
    setExpandedKeys(previous => {
      const next = new Set(previous);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  function hideSearch() {
    onSearchOpenChange(false);
    const previous = focusBeforeSearchRef.current;
    focusBeforeSearchRef.current = null;
    if (previous?.isConnected) {
      previous.focus({ preventScroll: true });
    }
  }

  /** Header magnifier: reveal (focused) or hide (clearing the query). */
  function toggleSearch() {
    if (!isSearchVisible) {
      onSearchOpenChange(true);
      return;
    }
    if (query) {
      onQueryChange('');
    }
    hideSearch();
  }

  function clearSearch() {
    onQueryChange('');
    searchInputRef?.current?.focus();
  }

  /**
   * `siblingIds`: the top-level notes of the note's section in display order,
   * when the note is one of them (it can then move up/down).
   */
  function noteMenuEntries(
    note: NoteSummaryDto,
    siblingIds?: ReadonlyArray<string>
  ): MenuEntry[] {
    const pinEntry: MenuEntry =
      note.pinnedAt === null
        ? {
            kind: 'item',
            id: 'pin',
            label: messages.pinNote,
            onSelect: () => onPinNote(note.id)
          }
        : {
            kind: 'item',
            id: 'unpin',
            label: messages.unpinNote,
            onSelect: () => onUnpinNote(note.id)
          };
    const fileEntries: MenuEntry[] = [
      {
        kind: 'item',
        id: 'export',
        label: messages.exportNote,
        onSelect: () => onExportNote(note.id)
      },
      {
        kind: 'item',
        id: 'export-pdf',
        label: messages.exportNotePdf,
        onSelect: () => onExportNotePdf(note.id)
      },
      {
        kind: 'item',
        id: 'delete',
        label: messages.deleteNote,
        isDanger: true,
        onSelect: () => onDeleteNote(note.id)
      }
    ];
    // A database row (listed only when pinned) moves with its database, not
    // through the tree's group and parent actions.
    if (note.databaseId !== null) {
      return [pinEntry, { kind: 'separator', id: 'separator' }, ...fileEntries];
    }
    const currentGroupId = note.groupId ?? null;
    const orderEntries: MenuEntry[] = siblingIds
      ? (['up', 'down'] as const).map<MenuEntry>(direction => {
          const reorder = adjacentReorder(siblingIds, note.id, direction);
          return {
            kind: 'item',
            id: `move-${direction}`,
            label: direction === 'up' ? messages.moveUp : messages.moveDown,
            isDisabled: reorder === null,
            onSelect: () => {
              if (reorder) {
                onReorderNote(note.id, reorder.anchorNoteId, reorder.placement);
              }
            }
          };
        })
      : [];
    const topLevelEntries: MenuEntry[] =
      note.parentId === null
        ? []
        : [
            {
              kind: 'item',
              id: 'move-top-level',
              label: messages.moveToTopLevel,
              onSelect: () => onMoveNoteToTopLevel(note.id, note.version)
            }
          ];
    return [
      ...orderEntries,
      ...(orderEntries.length > 0
        ? [{ kind: 'separator', id: 'order-separator' } as const]
        : []),
      { kind: 'heading', id: 'move-heading', label: messages.moveToHeading },
      ...orderedGroups.map<MenuEntry>(group => ({
        kind: 'item',
        id: `move-${group.id}`,
        label: group.name,
        isChecked: currentGroupId === group.id,
        isDisabled: currentGroupId === group.id,
        onSelect: () => onMoveNote(note.id, group.id)
      })),
      {
        kind: 'item',
        id: 'move-ungrouped',
        label: messages.ungrouped,
        isChecked: currentGroupId === null,
        isDisabled: currentGroupId === null,
        onSelect: () => onMoveNote(note.id, null)
      },
      pinEntry,
      {
        kind: 'item',
        id: 'add-subpage',
        label: messages.addSubpage,
        onSelect: () => onCreateSubpage(note.id)
      },
      ...topLevelEntries,
      { kind: 'separator', id: 'separator' },
      ...fileEntries
    ];
  }

  function groupMenuEntries(group: SectionGroup): MenuEntry[] {
    return [
      {
        kind: 'item',
        id: 'new-note',
        label: messages.newNoteInGroup,
        onSelect: () => onCreateNote(group.id)
      },
      {
        kind: 'item',
        id: 'rename',
        label: messages.renameGroup,
        onSelect: () => onRenameGroup(group.id)
      },
      {
        kind: 'item',
        id: 'export',
        label: messages.exportGroup,
        onSelect: () => onExportGroup(group.id)
      },
      {
        kind: 'item',
        id: 'export-pdf',
        label: messages.exportGroupPdf,
        onSelect: () => onExportGroupPdf(group.id)
      },
      { kind: 'separator', id: 'separator' },
      {
        kind: 'item',
        id: 'delete',
        label: messages.deleteGroup,
        isDanger: true,
        onSelect: () => onDeleteGroup(group.id)
      }
    ];
  }

  /**
   * Drop handlers of a top-level row: the upper half places the dragged note
   * before it, the lower half after it. A dragged child page or row is not
   * reorderable, so its drop falls back to the section (move to group).
   */
  function rowDropTarget(
    note: NoteSummaryDto,
    siblingIds: ReadonlyArray<string>
  ): NoteListItemDropTarget {
    return {
      placement: rowDrop?.anchorNoteId === note.id ? rowDrop.placement : null,
      onDragOver: event => {
        if (!carriesNoteDrag(Array.from(event.dataTransfer.types))) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = 'move';
        const rect = event.currentTarget.getBoundingClientRect();
        const placement = placementFromPointer(
          event.clientY,
          rect.top,
          rect.height
        );
        setDropTargetKey(null);
        setRowDrop(current =>
          current?.anchorNoteId === note.id && current.placement === placement
            ? current
            : { anchorNoteId: note.id, placement }
        );
      },
      onDragLeave: event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setRowDrop(current =>
            current?.anchorNoteId === note.id ? null : current
          );
        }
      },
      onDrop: event => {
        const noteId = readNoteDragData(event.dataTransfer);
        const target = rowDrop?.anchorNoteId === note.id ? rowDrop : null;
        setRowDrop(null);
        setDropTargetKey(null);
        const dragged = noteId
          ? notes.find(candidate => candidate.id === noteId)
          : undefined;
        if (
          !dragged ||
          !target ||
          dragged.parentId !== null ||
          dragged.databaseId !== null
        ) {
          // Not a reorder: let the section handle it (move to group).
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (!isReorderNoOp(siblingIds, dragged.id, target)) {
          onReorderNote(dragged.id, target.anchorNoteId, target.placement);
        }
      }
    };
  }

  /**
   * `shortcut`: a row of the Pinned or Recent section (flat, with the hint of
   * where the note lives; the Pinned section needs no pin mark).
   */
  function renderNoteItem(
    note: NoteSummaryDto,
    depth: number,
    childToggle?: NoteListItemChildToggle,
    siblingIds?: ReadonlyArray<string>,
    shortcut?: { hint: string; isPinMarkHidden: boolean }
  ) {
    return (
      <NoteListItem
        noteId={note.id}
        title={note.title}
        tooltip={messages.updatedTooltip(
          formatNoteTimestamp(note.updatedAt, now)
        )}
        isSelected={note.id === selectedNoteId}
        menuLabel={messages.noteActions(note.title)}
        menuEntries={noteMenuEntries(note, siblingIds)}
        onSelect={onSelectNote}
        onSelectInNewTab={onOpenNoteInNewTab}
        depth={depth}
        childToggle={childToggle}
        icon={note.kind === NOTE_KINDS.meeting ? 'mic' : undefined}
        hint={shortcut?.hint}
        isPinned={note.pinnedAt !== null && shortcut?.isPinMarkHidden !== true}
        dropTarget={siblingIds ? rowDropTarget(note, siblingIds) : undefined}
      />
    );
  }

  /**
   * Pinned or Recent, above the groups: flat rows (sub-notes included) that
   * open exactly like the tree's, each with a hint of where the note lives.
   * Hidden when empty.
   */
  function renderShortcutSection(
    section: {
      kind: 'pinned' | 'recent';
      title: string;
      toggleLabel: string;
      collapse: SectionCollapse;
    },
    entries: ReadonlyArray<HintedNote>
  ) {
    if (entries.length === 0) {
      return null;
    }
    const { isCollapsed } = section.collapse;
    return (
      <section
        className={`sidebar__section sidebar__section--shortcuts sidebar__section--${section.kind}`}
        aria-label={section.title}
      >
        <SectionHeader
          title={section.title}
          countLabel={messages.noteCount(entries.length)}
          isCollapsed={isCollapsed}
          toggleLabel={section.toggleLabel}
          onToggle={section.collapse.toggle}
        />
        {isCollapsed ? null : (
          <ul className="sidebar__list">
            {entries.map(({ note, hint }) => (
              <li key={note.id}>
                {renderNoteItem(note, 0, undefined, undefined, {
                  hint,
                  isPinMarkHidden: section.kind === 'pinned'
                })}
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }

  /** `siblingIds`: set for a top-level node (its section, in display order). */
  function renderTreeNode(
    node: NoteTreeNode,
    depth: number,
    siblingIds?: ReadonlyArray<string>
  ) {
    const { note, children } = node;
    if (children.length === 0) {
      return (
        <li key={note.id}>
          {renderNoteItem(note, depth, undefined, siblingIds)}
        </li>
      );
    }
    const isExpanded = !collapsedNoteIds.has(note.id);
    return (
      <li key={note.id}>
        {renderNoteItem(
          note,
          depth,
          {
            isExpanded,
            label: messages.toggleSubpages(note.title),
            onToggle: () => toggleNote(note.id)
          },
          siblingIds
        )}
        {isExpanded ? (
          <ul className="sidebar__list sidebar__list--nested">
            {children.map(child => renderTreeNode(child, depth + 1))}
          </ul>
        ) : null}
      </li>
    );
  }

  function dropHandlers(key: string, groupId: string | null) {
    return {
      onDragOver: (event: DragEvent<HTMLElement>) => {
        if (carriesNoteDrag(Array.from(event.dataTransfer.types))) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          setDropTargetKey(key);
        }
      },
      onDragLeave: (event: DragEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setDropTargetKey(current => (current === key ? null : current));
        }
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        const noteId = readNoteDragData(event.dataTransfer);
        setDropTargetKey(null);
        setRowDrop(null);
        if (noteId) {
          event.preventDefault();
          const note = notes.find(candidate => candidate.id === noteId);
          if (note && (note.groupId ?? null) !== groupId) {
            onMoveNote(noteId, groupId);
          }
        }
      }
    };
  }

  function renderSection(section: NoteSection) {
    const key = section.kind === 'group' ? section.key : UNGROUPED_SECTION_KEY;
    const title =
      section.kind === 'group' ? section.group.name : messages.ungrouped;
    const isCollapsed = collapsedKeys.has(key);
    // Reorder works on the whole section, hidden notes included.
    const siblingIds = section.notes.map(note => note.id);
    const isLimitExpanded = expandedKeys.has(key);
    const { visibleRoots, hasToggle } = limitGroupRoots(
      section.notes,
      isLimitExpanded,
      selectedRootId
    );
    const listId = `${sectionListIdPrefix}-${key}`;
    const classes = ['sidebar__section'];
    if (dropTargetKey === key) {
      classes.push('sidebar__section--drop-target');
    }
    return (
      <section
        key={key}
        className={classes.join(' ')}
        {...dropHandlers(key, sectionGroupId(section))}
      >
        <SectionHeader
          title={title}
          countLabel={messages.noteCount(section.notes.length)}
          isCollapsed={isCollapsed}
          toggleLabel={messages.toggleGroup(title)}
          menuLabel={
            section.kind === 'group' ? messages.groupActions(title) : undefined
          }
          menuEntries={
            section.kind === 'group'
              ? groupMenuEntries(section.group)
              : undefined
          }
          addLabel={
            section.kind === 'group'
              ? messages.newNoteInGroupButton(title)
              : undefined
          }
          onAdd={
            section.kind === 'group'
              ? () => onCreateNote(section.group.id)
              : undefined
          }
          onToggle={() => toggleSection(key)}
        />
        {isCollapsed ? null : section.notes.length > 0 ? (
          <>
            <ul id={listId} className="sidebar__list">
              {visibleRoots.map(note => {
                const node = treeNodesById.get(note.id);
                return node ? renderTreeNode(node, 0, siblingIds) : null;
              })}
            </ul>
            {hasToggle ? (
              <div className="sidebar__show-more">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-expanded={isLimitExpanded}
                  aria-controls={listId}
                  onClick={() => toggleSectionLimit(key)}
                >
                  {isLimitExpanded ? messages.showLess : messages.showMore}
                </Button>
              </div>
            ) : null}
          </>
        ) : (
          <p className="sidebar__empty">{messages.emptyGroup}</p>
        )}
      </section>
    );
  }

  function renderContent() {
    if (status === 'error') {
      return (
        <div className="sidebar__message" role="alert">
          <p>{messages.loadFailed}</p>
          <Button size="sm" onClick={onRetry}>
            {messages.retry}
          </Button>
        </div>
      );
    }
    if (isSearching) {
      return searchResults.length > 0 ? (
        <section
          className="sidebar__section"
          aria-label={messages.searchResults}
        >
          <h2 className="sidebar__heading">{messages.searchResults}</h2>
          <ul className="sidebar__list sidebar__list--flat">
            {searchResults.map(note => (
              <li key={note.id}>{renderNoteItem(note, 0)}</li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="sidebar__message">{messages.noResults}</p>
      );
    }
    // Like the groups, Pinned and Recent are hidden while filtering (the
    // results replace them all).
    return (
      <>
        {renderShortcutSection(
          {
            kind: 'pinned',
            title: messages.pinned,
            toggleLabel: messages.togglePinned,
            collapse: pinnedSection
          },
          selectPinnedNotes(notes, groups)
        )}
        {renderShortcutSection(
          {
            kind: 'recent',
            title: messages.recent,
            toggleLabel: messages.toggleRecent,
            collapse: recentSection
          },
          selectRecentNotes(notes, noteOpenTimes, groups)
        )}
        {buildNoteSections(topLevelNotes, orderedGroups).map(renderSection)}
      </>
    );
  }

  return (
    <nav className="sidebar" aria-label={sharedMessages.appName}>
      <header className="sidebar__header">
        <button
          type="button"
          className="sidebar__brand"
          title={homeLabel}
          aria-label={homeBrandLabel}
          aria-keyshortcuts={homeKeyShortcuts}
          onClick={onGoHome}
        >
          {sharedMessages.appName}
        </button>
        <IconButton
          icon="search"
          label={searchToggleLabel}
          aria-keyshortcuts={searchKeyShortcuts}
          aria-expanded={isSearchVisible}
          aria-controls={isSearchVisible ? searchId : undefined}
          className={
            isSearchVisible
              ? 'sidebar__search-toggle sidebar__search-toggle--active'
              : 'sidebar__search-toggle'
          }
          // Keeps focus in the filter, so its blur never hides it before
          // this click toggles it.
          onMouseDown={event => event.preventDefault()}
          onClick={toggleSearch}
        />
      </header>
      {isSearchVisible ? (
        <div id={searchId} className="sidebar__search">
          <Icon name="search" size={14} className="sidebar__search-icon" />
          <TextInput
            ref={searchInputRef}
            type="search"
            value={query}
            aria-label={messages.searchLabel}
            placeholder={messages.searchPlaceholder}
            className={
              query
                ? 'sidebar__search-input sidebar__search-input--clearable'
                : 'sidebar__search-input'
            }
            // Mounted only when someone opens the filter, so focus follows.
            autoFocus
            onFocus={event => {
              if (
                focusBeforeSearchRef.current === null &&
                event.relatedTarget instanceof HTMLElement
              ) {
                focusBeforeSearchRef.current = event.relatedTarget;
              }
            }}
            onBlur={event => {
              // An empty filter left behind folds away; a query keeps it.
              const isInsideSearch =
                event.currentTarget.parentElement?.contains(
                  event.relatedTarget as Node | null
                );
              if (!query && !isInsideSearch) {
                focusBeforeSearchRef.current = null;
                onSearchOpenChange(false);
              }
            }}
            onChange={event => onQueryChange(event.target.value)}
            onKeyDown={event => {
              if (event.key !== 'Escape') {
                return;
              }
              event.preventDefault();
              if (query) {
                onQueryChange('');
              } else {
                hideSearch();
              }
            }}
          />
          {query ? (
            <IconButton
              icon="close"
              size="sm"
              label={messages.clearSearch}
              className="sidebar__search-clear"
              onClick={clearSearch}
            />
          ) : null}
        </div>
      ) : null}
      <div className="sidebar__actions">
        <SidebarAction
          icon="pencil"
          label={messages.newNote}
          tooltip={newNoteLabel}
          shortcutHint={newNoteShortcut}
          keyShortcuts={newNoteKeyShortcuts}
          onClick={onNewNote}
        />
        <SidebarAction
          icon="mic"
          label={newMeetingLabel}
          onClick={onNewMeeting}
        />
        <SidebarAction
          icon="folderPlus"
          label={messages.newGroup}
          onClick={onCreateGroup}
        />
      </div>
      <div
        ref={contentRef}
        className="sidebar__content"
        onDragEnd={() => {
          setRowDrop(null);
          setDropTargetKey(null);
        }}
      >
        {renderContent()}
      </div>
    </nav>
  );
}
