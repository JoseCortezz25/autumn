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
    // The tree lists the pages (not the row): Projects and Ideas are pinned.
    const tree = markup.slice(markup.indexOf('section-header__title">Work<'));
    expect(tree.match(/note-item__pin/g)).toHaveLength(2);
  });

  it('leaves pinned notes out of Recent', () => {
    const recent = sectionMarkup(
      renderSidebar({ notes: pinnedNotes }),
      'recent'
    );
    expect(titlesIn(recent)).toEqual(['Inbox']);
    expect(recent).not.toContain('note-item__pin');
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

describe('NoteSidebar group note limit', () => {
  const { showMore, showLess } = noteMessages.sidebar;

  /** `count` top-level notes "Note 1"… in manual order, all in `groupId`. */
  function groupNotes(
    count: number,
    groupId: string | null = 'work'
  ): NoteSummaryDto[] {
    return Array.from({ length: count }, (_, index) =>
      note(`note-${index + 1}`, index, {
        title: `Note ${index + 1}`,
        groupId,
        position: index
      })
    );
  }

  function noteTitles(count: number): string[] {
    return Array.from({ length: count }, (_, index) => `Note ${index + 1}`);
  }

  /** Markup of the group section titled `title` (header included). */
  function groupSection(markup: string, title: string): string {
    const start = markup.indexOf(`section-header__title">${title}<`);
    expect(start).toBeGreaterThanOrEqual(0);
    return markup.slice(start, markup.indexOf('</section>', start));
  }

  function toggleButton(section: string): string | null {
    return (
      section.match(
        /<button[^>]*aria-controls="[^"]*"[^>]*>[^]*?<\/button>/
      )?.[0] ?? null
    );
  }

  it('shows the first seven top-level notes and "Show more" past the limit', () => {
    const work = groupSection(renderSidebar({ notes: groupNotes(8) }), 'Work');
    expect(titlesIn(work)).toEqual(noteTitles(7));
    const button = toggleButton(work);
    expect(button).toContain('type="button"');
    expect(button).toContain('aria-expanded="false"');
    expect(button).toContain(`>${showMore}<`);
    expect(work).not.toContain(showLess);
    // The button controls the group's list.
    const listId = work.match(/<ul id="([^"]+)" class="sidebar__list">/)?.[1];
    expect(listId).toBeDefined();
    expect(button).toContain(`aria-controls="${listId}"`);
  });

  it('shows no button for a group with seven top-level notes or fewer', () => {
    const work = groupSection(renderSidebar({ notes: groupNotes(7) }), 'Work');
    expect(titlesIn(work)).toEqual(noteTitles(7));
    expect(toggleButton(work)).toBeNull();
    expect(work).not.toContain(showMore);
  });

  it('counts top-level notes only and keeps sub-notes under visible roots', () => {
    const notes = [
      ...groupNotes(7),
      note('child', 50, {
        title: 'Child',
        parentId: 'note-1',
        groupId: 'work'
      })
    ];
    const work = groupSection(renderSidebar({ notes }), 'Work');
    expect(titlesIn(work)).toEqual([
      'Note 1',
      'Child',
      ...noteTitles(7).slice(1)
    ]);
    expect(toggleButton(work)).toBeNull();
  });

  it('limits the Ungrouped section too', () => {
    const ungrouped = groupSection(
      renderSidebar({ notes: groupNotes(9, null) }),
      noteMessages.sidebar.ungrouped
    );
    expect(titlesIn(ungrouped)).toEqual(noteTitles(7));
    expect(ungrouped).toContain(`>${showMore}<`);
  });

  it('keeps the open note visible in its place while collapsed', () => {
    const work = groupSection(
      renderSidebar({ notes: groupNotes(10), selectedNoteId: 'note-9' }),
      'Work'
    );
    expect(titlesIn(work)).toEqual([...noteTitles(7), 'Note 9']);
    expect(work).toMatch(/note-item--selected" data-note-id="note-9"/);
    // Other notes are still hidden, so the button stays.
    expect(toggleButton(work)).toContain(`>${showMore}<`);
  });

  it('keeps the root of an open sub-note visible while collapsed', () => {
    const notes = [
      ...groupNotes(10),
      note('deep', 50, {
        title: 'Deep',
        parentId: 'note-10',
        groupId: 'work'
      })
    ];
    const work = groupSection(
      renderSidebar({ notes, selectedNoteId: 'deep' }),
      'Work'
    );
    expect(titlesIn(work)).toEqual([...noteTitles(7), 'Note 10', 'Deep']);
  });

  it('does not limit search results', () => {
    const markup = renderSidebar({
      notes: groupNotes(10),
      query: 'note',
      isSearching: true
    });
    expect(titlesIn(markup)).toEqual(noteTitles(10));
    expect(markup).not.toContain(showMore);
  });

  it('does not limit the Pinned and Recent sections', () => {
    // Nine pinned notes for Pinned and nine more for Recent (it skips pins).
    const notes = groupNotes(18).map(entry => ({
      ...entry,
      pinnedAt: entry.position < 9 ? entry.position + 1 : null
    }));
    const markup = renderSidebar({
      notes,
      noteOpenTimes: new Map(notes.map(entry => [entry.id, entry.position]))
    });
    expect(titlesIn(sectionMarkup(markup, 'pinned'))).toHaveLength(9);
    expect(titlesIn(sectionMarkup(markup, 'recent'))).toHaveLength(9);
    expect(titlesIn(groupSection(markup, 'Work'))).toEqual(noteTitles(7));
  });
});

describe('NoteSidebar search results', () => {
  const host = note('host', 10, { title: 'Leads', groupId: 'work' });
  const row = note('row', 20, {
    title: 'Leads Meeting',
    parentId: 'host',
    databaseId: 'db'
  });

  it('lists database rows with a hint naming their host page', () => {
    const markup = renderSidebar({
      notes: [row],
      locationNotes: [host, row],
      query: 'leads meeting',
      isSearching: true
    });
    expect(titlesIn(markup)).toEqual(['Leads Meeting']);
    expect(markup).toContain(
      `>Leads Meeting</span><span class="note-item__hint">Leads</span>`
    );
    expect(markup).not.toContain(noteMessages.sidebar.noResults);
  });

  it('hints a top-level result with its group', () => {
    const markup = renderSidebar({
      notes: [host],
      query: 'leads',
      isSearching: true
    });
    expect(markup).toContain(
      `>Leads</span><span class="note-item__hint">Work</span>`
    );
  });
});
