import { useEffect, useRef, useState } from 'react';
import type { DragEvent, ReactNode, Ref } from 'react';
import type { NoteSummaryDto } from '../../api/note.contracts';
import type { NoteListStatus } from '../../hooks/use-note-list';
import {
  UNGROUPED_SECTION_KEY,
  buildNoteSections,
  sectionKeyOfNote,
  sortGroupsByPosition
} from '../../model/note-sections';
import type { NoteSection, SectionGroup } from '../../model/note-sections';
import { formatNoteTimestamp } from '../../model/format-timestamp';
import { noteMessages } from '../../messages';
import { NOTE_DRAG_MIME, NoteListItem } from '../molecules/note-list-item';
import { SectionHeader } from '../molecules/section-header';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { Icon } from '@/shared/ui/atoms/icon';
import { TextInput } from '@/shared/ui/atoms/text-input';
import { Button } from '@/shared/ui/atoms/button';
import type { MenuEntry } from '@/shared/ui/molecules/menu-popover';
import { sharedMessages } from '@/shared/i18n/messages';
import './note-sidebar.css';

const messages = noteMessages.sidebar;

export interface NoteSidebarProps {
  notes: ReadonlyArray<NoteSummaryDto>;
  groups: ReadonlyArray<SectionGroup>;
  query: string;
  isSearching: boolean;
  status: NoteListStatus;
  selectedNoteId: string | null;
  searchInputRef?: Ref<HTMLInputElement>;
  footer?: ReactNode;
  /** Accessible name (and tooltip) of the collapse button. */
  collapseLabel: string;
  /** `aria-keyshortcuts` of the collapse button. */
  collapseKeyShortcuts: string;
  /** Accessible name (and tooltip) of the graph view button. */
  graphLabel: string;
  graphKeyShortcuts: string;
  /** Accessible name (and tooltip) of the Home button. */
  homeLabel: string;
  /** Accessible name of the app name button (it also goes Home). */
  homeBrandLabel: string;
  homeKeyShortcuts: string;
  /** Home is the current view (no open note, no graph). */
  isHome: boolean;
  onGoHome: () => void;
  /** Accessible name (and tooltip) of the header "New note" button. */
  newNoteLabel: string;
  /**
   * A note to reveal once it is listed: its group is expanded and it is
   * scrolled into view (set after creating a note).
   */
  revealNoteId: string | null;
  isGraphOpen: boolean;
  onCollapse: () => void;
  onToggleGraph: () => void;
  onQueryChange: (query: string) => void;
  onRetry: () => void;
  onSelectNote: (noteId: string) => void;
  /** Header "New note": the shell picks the group (the open note's). */
  onNewNote: () => void;
  /** New note in a specific group (`null`: ungrouped). */
  onCreateNote: (groupId: string | null) => void;
  onCreateGroup: () => void;
  onRenameGroup: (groupId: string) => void;
  onDeleteGroup: (groupId: string) => void;
  onDeleteNote: (noteId: string) => void;
  onMoveNote: (noteId: string, groupId: string | null) => void;
  onExportNote: (noteId: string) => void;
  onExportGroup: (groupId: string) => void;
}

function sectionGroupId(section: NoteSection): string | null {
  return section.kind === 'group' ? section.group.id : null;
}

export function NoteSidebar({
  notes,
  groups,
  query,
  isSearching,
  status,
  selectedNoteId,
  searchInputRef,
  footer,
  collapseLabel,
  collapseKeyShortcuts,
  graphLabel,
  graphKeyShortcuts,
  homeLabel,
  homeBrandLabel,
  homeKeyShortcuts,
  isHome,
  onGoHome,
  newNoteLabel,
  revealNoteId,
  isGraphOpen,
  onCollapse,
  onToggleGraph,
  onQueryChange,
  onRetry,
  onSelectNote,
  onNewNote,
  onCreateNote,
  onCreateGroup,
  onRenameGroup,
  onDeleteGroup,
  onDeleteNote,
  onMoveNote,
  onExportNote,
  onExportGroup
}: NoteSidebarProps) {
  const [collapsedKeys, setCollapsedKeys] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const revealedNoteIdRef = useRef<string | null>(null);
  const now = Date.now();
  const orderedGroups = sortGroupsByPosition(groups);
  const revealNote = revealNoteId
    ? notes.find(note => note.id === revealNoteId)
    : undefined;
  const revealSectionKey = revealNote
    ? sectionKeyOfNote(revealNote, groups)
    : null;

  // Reveal a just-created note once it shows up in the list: expand its group
  // (if collapsed) and scroll it into view. Runs once per note.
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
    const frame = requestAnimationFrame(() => {
      contentRef.current
        ?.querySelector(`[data-note-id="${CSS.escape(revealNoteId)}"]`)
        ?.scrollIntoView({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [revealNoteId, revealSectionKey]);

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

  function noteMenuEntries(note: NoteSummaryDto): MenuEntry[] {
    const currentGroupId = note.groupId ?? null;
    return [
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
      { kind: 'separator', id: 'separator' },
      {
        kind: 'item',
        id: 'export',
        label: messages.exportNote,
        onSelect: () => onExportNote(note.id)
      },
      {
        kind: 'item',
        id: 'delete',
        label: messages.deleteNote,
        isDanger: true,
        onSelect: () => onDeleteNote(note.id)
      }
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

  function renderNote(note: NoteSummaryDto) {
    return (
      <li key={note.id}>
        <NoteListItem
          noteId={note.id}
          title={note.title}
          timestampLabel={formatNoteTimestamp(note.updatedAt, now)}
          isSelected={note.id === selectedNoteId}
          menuLabel={messages.noteActions(note.title)}
          menuEntries={noteMenuEntries(note)}
          onSelect={onSelectNote}
        />
      </li>
    );
  }

  function dropHandlers(key: string, groupId: string | null) {
    return {
      onDragOver: (event: DragEvent<HTMLElement>) => {
        if (event.dataTransfer.types.includes(NOTE_DRAG_MIME)) {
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
        const noteId = event.dataTransfer.getData(NOTE_DRAG_MIME);
        setDropTargetKey(null);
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
          <ul className="sidebar__list">{section.notes.map(renderNote)}</ul>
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
      return notes.length > 0 ? (
        <section
          className="sidebar__section"
          aria-label={messages.searchResults}
        >
          <h2 className="sidebar__heading">{messages.searchResults}</h2>
          <ul className="sidebar__list sidebar__list--flat">
            {notes.map(renderNote)}
          </ul>
        </section>
      ) : (
        <p className="sidebar__message">{messages.noResults}</p>
      );
    }
    return buildNoteSections(notes, orderedGroups).map(renderSection);
  }

  return (
    <nav className="sidebar" aria-label={sharedMessages.appName}>
      <header className="sidebar__header">
        <div className="sidebar__title">
          <IconButton
            icon="sidebar"
            label={collapseLabel}
            aria-keyshortcuts={collapseKeyShortcuts}
            onClick={onCollapse}
          />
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
        </div>
        <div className="sidebar__actions">
          <IconButton
            icon="home"
            label={homeLabel}
            aria-current={isHome ? 'page' : undefined}
            aria-keyshortcuts={homeKeyShortcuts}
            className={isHome ? 'sidebar__action--active' : undefined}
            onClick={onGoHome}
          />
          <IconButton
            icon="graph"
            label={graphLabel}
            aria-pressed={isGraphOpen}
            aria-keyshortcuts={graphKeyShortcuts}
            className={isGraphOpen ? 'sidebar__graph--active' : undefined}
            onClick={onToggleGraph}
          />
          <IconButton
            icon="folderPlus"
            label={messages.newGroup}
            onClick={onCreateGroup}
          />
          <IconButton icon="plus" label={newNoteLabel} onClick={onNewNote} />
        </div>
      </header>
      <div className="sidebar__search">
        <Icon name="search" size={14} className="sidebar__search-icon" />
        <TextInput
          ref={searchInputRef}
          type="search"
          value={query}
          aria-label={messages.searchLabel}
          placeholder={messages.searchPlaceholder}
          className="sidebar__search-input"
          onChange={event => onQueryChange(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Escape' && query) {
              event.preventDefault();
              onQueryChange('');
            }
          }}
        />
      </div>
      <div ref={contentRef} className="sidebar__content">
        {renderContent()}
      </div>
      {footer ? <footer className="sidebar__footer">{footer}</footer> : null}
    </nav>
  );
}
