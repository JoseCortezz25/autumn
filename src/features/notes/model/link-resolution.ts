import { isLinkableTitle, normalizeLinkKey } from './wikilink';

/** Minimal title entry (mirrors `NoteTitleDto`). */
export interface LinkTitleEntry {
  id: string;
  title: string;
  createdAt: number;
}

export const LINK_STATES = {
  resolved: 'resolved',
  ambiguous: 'ambiguous',
  unresolved: 'unresolved'
} as const;

export type LinkState = (typeof LINK_STATES)[keyof typeof LINK_STATES];

export interface LinkResolution {
  state: LinkState;
  /** Note the link opens (the oldest one with the title), if any. */
  noteId: string | null;
  /** Notes sharing the title (0 when unresolved). */
  matchCount: number;
}

export interface LinkTitleIndex {
  resolve: (target: string) => LinkResolution;
  /** One entry per distinct linkable title (the note a link would open). */
  titles: ReadonlyArray<LinkTitleEntry>;
}

function isOlder(candidate: LinkTitleEntry, current: LinkTitleEntry): boolean {
  return (
    candidate.createdAt < current.createdAt ||
    (candidate.createdAt === current.createdAt && candidate.id < current.id)
  );
}

/**
 * Client-side copy of the resolution rule (contract §9.2): a link opens the
 * oldest note with its normalized title. Used only for styling and
 * autocomplete; navigation asks the core (`resolve_note_link`).
 */
export function buildLinkTitleIndex(
  entries: ReadonlyArray<LinkTitleEntry>
): LinkTitleIndex {
  const winners = new Map<string, LinkTitleEntry>();
  const counts = new Map<string, number>();
  for (const entry of entries) {
    const key = normalizeLinkKey(entry.title);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    const current = winners.get(key);
    if (!current || isOlder(entry, current)) {
      winners.set(key, entry);
    }
  }
  const titles = [...winners.values()]
    .filter(entry => isLinkableTitle(entry.title))
    .sort((a, b) => a.title.localeCompare(b.title));
  return {
    titles,
    resolve: target => {
      const key = normalizeLinkKey(target);
      const winner = winners.get(key);
      const matchCount = counts.get(key) ?? 0;
      if (!winner) {
        return { state: LINK_STATES.unresolved, noteId: null, matchCount: 0 };
      }
      return {
        state: matchCount > 1 ? LINK_STATES.ambiguous : LINK_STATES.resolved,
        noteId: winner.id,
        matchCount
      };
    }
  };
}

export const EMPTY_LINK_TITLE_INDEX: LinkTitleIndex = buildLinkTitleIndex([]);
