import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { NoteSummaryDto } from '../../api/note.contracts';
import { noteMessages } from '../../messages';
import type { NoteOpenTimes } from '../../model/recent-notes';
import { NoteSidebar } from './note-sidebar';
import type { NoteSidebarProps } from './note-sidebar';

function note(
  id: string,
  updatedAt: number,
  options: Partial<NoteSummaryDto> = {}
): NoteSummaryDto {
  return {
    kind: 'page',
    id,
    title: id,
    groupId: null,
    version: 1,
    createdAt: 0,
    updatedAt,
    parentId: null,
    databaseId: null,
    position: 0,
    pinnedAt: null,
    ...options
  };
}

const noop = () => undefined;

function renderSidebar(
  props: Partial<NoteSidebarProps> & {
    notes: ReadonlyArray<NoteSummaryDto>;
    noteOpenTimes?: NoteOpenTimes;
  }
): string {
  return renderToStaticMarkup(
    <NoteSidebar
      groups={[{ id: 'work', name: 'Work', position: 0 }]}
      query=""
      isSearching={false}
      status="ready"
      selectedNoteId={null}
      noteOpenTimes={new Map()}
      isSearchOpen={false}
      searchToggleLabel="Search"
      searchKeyShortcuts="Meta+Shift+F"
      homeLabel="Home"
      homeBrandLabel="Home"
      homeKeyShortcuts="Meta+D"
      onGoHome={noop}
      newNoteLabel="New note"
      newMeetingLabel="New meeting"
      newNoteShortcut="⌘N"
      newNoteKeyShortcuts="Meta+N"
      revealNoteId={null}
      onSearchOpenChange={noop}
      onQueryChange={noop}
      onRetry={noop}
      onSelectNote={noop}
      onOpenNoteInNewTab={noop}
      onCreateSubpage={noop}
      onNewNote={noop}
      onNewMeeting={noop}
      onCreateNote={noop}
      onCreateGroup={noop}
      onRenameGroup={noop}
      onDeleteGroup={noop}
      onDeleteNote={noop}
      onPinNote={noop}
      onUnpinNote={noop}
      onMoveNote={noop}
      onReorderNote={noop}
      onMoveNoteToTopLevel={noop}
      onExportNote={noop}
      onExportNotePdf={noop}
      onExportGroup={noop}
      onExportGroupPdf={noop}
      {...props}
    />
  );
}

/** Markup of a Pinned or Recent section, or `null` when it is not rendered. */
function sectionMarkup(
  markup: string,
  kind: 'pinned' | 'recent'
): string | null {
  const start = markup.indexOf(`sidebar__section--${kind}`);
  if (start < 0) {
    return null;
  }
  const end = markup.indexOf('</section>', start);
  return markup.slice(start, end);
}

function recentSection(markup: string): string | null {
  return sectionMarkup(markup, 'recent');
}

function titlesIn(section: string | null): string[] {
  return Array.from(
    section?.matchAll(/class="note-item__title">([^<]*)</g) ?? [],
    match => match[1]
  );
}

const NOTES = [
  note('parent', 10, { title: 'Projects', groupId: 'work' }),
  note('child', 20, { title: 'Ideas', parentId: 'parent', groupId: 'work' }),
  note('loose', 5, { title: 'Inbox' })
];

describe('NoteSidebar Recent section', () => {
  it('lists recent notes above the groups, with where each one lives', () => {
    const markup = renderSidebar({
      notes: NOTES,
      noteOpenTimes: new Map([['loose', 100]])
    });
    const recent = recentSection(markup);
    expect(recent).not.toBeNull();
    expect(markup.indexOf('sidebar__section--recent')).toBeLessThan(
      markup.indexOf('>Work<')
    );
    // Opened last, then by update: Inbox, Ideas (a sub-note), Projects.
    expect(titlesIn(recent)).toEqual(['Inbox', 'Ideas', 'Projects']);
    expect(recent).toContain(
      `>Ideas</span><span class="note-item__hint">Projects</span>`
    );
    expect(recent).toContain(
      `>Projects</span><span class="note-item__hint">Work</span>`
    );
    expect(recent).toContain(
      `>Inbox</span><span class="note-item__hint">${noteMessages.sidebar.ungrouped}</span>`
    );
  });

  it('highlights the active note', () => {
    const recent = recentSection(
      renderSidebar({ notes: NOTES, selectedNoteId: 'child' })
    );
    expect(recent?.match(/note-item--selected/g)).toHaveLength(1);
    expect(recent).toMatch(
      /note-item--selected" data-note-id="child"[^]*?aria-current="page"/
    );
  });

  it('is hidden while filtering and when there is nothing to show', () => {
    expect(
      recentSection(
        renderSidebar({ notes: NOTES, query: 'idea', isSearching: true })
      )
    ).toBeNull();
    expect(
      recentSection(
        renderSidebar({ notes: [], noteOpenTimes: new Map([['gone', 1]]) })
      )
    ).toBeNull();
  });
});

describe('NoteSidebar Pinned section', () => {
  const pinnedNotes = [
    note('parent', 10, { title: 'Projects', groupId: 'work', pinnedAt: 300 }),
    note('child', 20, {
      title: 'Ideas',
      parentId: 'parent',
      groupId: 'work',
      pinnedAt: 100
    }),
    note('loose', 5, { title: 'Inbox' }),
    note('row', 1, {
      title: 'Task',
      parentId: 'parent',
      databaseId: 'db',
      pinnedAt: 200
    })
  ];

  it('lists pinned notes by pin time above Recent and the groups', () => {
    const markup = renderSidebar({ notes: pinnedNotes });
    const pinned = sectionMarkup(markup, 'pinned');
    expect(pinned).not.toBeNull();
    expect(markup.indexOf('sidebar__section--pinned')).toBeLessThan(
      markup.indexOf('sidebar__section--recent')
    );
    expect(markup.indexOf('sidebar__section--recent')).toBeLessThan(
      markup.indexOf('section-header__title">Work<')
    );
    // Oldest pin first; a pinned database row is listed under its host.
    expect(titlesIn(pinned)).toEqual(['Ideas', 'Task', 'Projects']);
    expect(pinned).toContain(
      `>Task</span><span class="note-item__hint">Projects</span>`
    );
    expect(pinned).toContain(`aria-label="${noteMessages.sidebar.pinned}"`);
  });

  it('marks pinned rows outside the Pinned section only', () => {
    const markup = renderSidebar({ notes: pinnedNotes });
    expect(sectionMarkup(markup, 'pinned')).not.toContain('note-item__pin');
    // Recent lists the pages (not the row): Projects and Ideas are pinned.
    expect(
      sectionMarkup(markup, 'recent')?.match(/note-item__pin/g)
    ).toHaveLength(2);
  });

  it('is hidden while filtering and when nothing is pinned', () => {
    expect(
      sectionMarkup(
        renderSidebar({
          notes: pinnedNotes,
          query: 'idea',
          isSearching: true
        }),
        'pinned'
      )
    ).toBeNull();
    expect(sectionMarkup(renderSidebar({ notes: NOTES }), 'pinned')).toBeNull();
  });
});
