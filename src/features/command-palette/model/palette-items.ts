import type { IconName } from '@/shared/ui/atoms/icon';
import { bestFuzzyScore } from './fuzzy-match';

/**
 * Pure building blocks of the command palette: the caller (the app shell)
 * describes the commands and notes it offers; this module filters, ranks and
 * groups them into sections and moves the active row.
 */

export const PALETTE_SECTION_IDS = {
  navigation: 'navigation',
  notes: 'notes',
  actions: 'actions'
} as const;

export type PaletteSectionId =
  (typeof PALETTE_SECTION_IDS)[keyof typeof PALETTE_SECTION_IDS];

/** A command row (navigation or action) offered by the caller. */
export interface PaletteCommand {
  id: string;
  label: string;
  icon: IconName;
  /** Muted text after the label (e.g. "Current"). */
  hint?: string;
  /** Formatted primary shortcut (`⌘D`, `Ctrl+D`). */
  shortcut?: string;
  /** Extra words the query may match (synonyms). */
  keywords?: ReadonlyArray<string>;
}

/** A note row; the caller resolves group names and timestamps. */
export interface PaletteNote {
  id: string;
  title: string;
  icon?: string | null;
  iconColor?: string | null;
  groupName: string | null;
  updatedAt: number;
  /** Formatted `updatedAt` shown on the right. */
  updatedLabel: string;
}

export interface PaletteSource {
  navigation: ReadonlyArray<PaletteCommand>;
  actions: ReadonlyArray<PaletteCommand>;
  notes: ReadonlyArray<PaletteNote>;
}

export type PaletteItemKind = 'command' | 'note';

export interface PaletteItem {
  /** Unique across sections (`command:home`, `note:<id>`). */
  key: string;
  kind: PaletteItemKind;
  /** Command id or note id. */
  targetId: string;
  label: string;
  icon: IconName;
  noteIcon?: string | null;
  noteIconColor?: string | null;
  hint?: string;
  /** Right-aligned muted text: a shortcut or a timestamp. */
  trailing?: string;
  /** `trailing` is a keyboard shortcut (rendered as `<kbd>`). */
  isShortcut: boolean;
}

export interface PaletteSection {
  id: PaletteSectionId;
  label: string;
  items: PaletteItem[];
}

export interface PaletteOptions {
  sectionLabels: Record<PaletteSectionId, string>;
  /** Title shown for a note without one. */
  untitledLabel: string;
  /** Notes listed with an empty query (most recently updated first). */
  recentNotesLimit?: number;
  /** Notes listed for a query. */
  matchedNotesLimit?: number;
}

export const DEFAULT_RECENT_NOTES_LIMIT = 8;
export const DEFAULT_MATCHED_NOTES_LIMIT = 50;

function commandItem(command: PaletteCommand): PaletteItem {
  return {
    key: `command:${command.id}`,
    kind: 'command',
    targetId: command.id,
    label: command.label,
    icon: command.icon,
    hint: command.hint,
    trailing: command.shortcut,
    isShortcut: Boolean(command.shortcut)
  };
}

function noteItem(note: PaletteNote, untitledLabel: string): PaletteItem {
  return {
    key: `note:${note.id}`,
    kind: 'note',
    targetId: note.id,
    label: note.title.trim() || untitledLabel,
    icon: 'note',
    noteIcon: note.icon ?? null,
    noteIconColor: note.iconColor ?? null,
    hint: note.groupName ?? undefined,
    trailing: note.updatedLabel,
    isShortcut: false
  };
}

interface Ranked<T> {
  value: T;
  score: number;
  order: number;
}

/** Matching values, best score first (ties keep the input order). */
function rankByQuery<T>(
  values: ReadonlyArray<T>,
  query: string,
  textsOf: (value: T) => { label: string; keywords?: ReadonlyArray<string> }
): T[] {
  const ranked: Ranked<T>[] = [];
  values.forEach((value, order) => {
    const { label, keywords } = textsOf(value);
    const score = bestFuzzyScore(query, label, keywords);
    if (score !== null) {
      ranked.push({ value, score, order });
    }
  });
  ranked.sort((a, b) => b.score - a.score || a.order - b.order);
  return ranked.map(entry => entry.value);
}

function byRecency(notes: ReadonlyArray<PaletteNote>): PaletteNote[] {
  return [...notes].sort(
    (a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id)
  );
}

/**
 * Sections in a fixed order (Navigation, Notes, Actions); empty sections are
 * dropped. An empty query lists every command and the most recent notes; a
 * query keeps only matches, best first.
 */
export function buildPaletteSections(
  source: PaletteSource,
  query: string,
  options: PaletteOptions
): PaletteSection[] {
  const recentLimit = options.recentNotesLimit ?? DEFAULT_RECENT_NOTES_LIMIT;
  const matchedLimit = options.matchedNotesLimit ?? DEFAULT_MATCHED_NOTES_LIMIT;
  const hasQuery = query.trim().length > 0;
  const commandTexts = (command: PaletteCommand) => ({
    label: command.label,
    keywords: command.keywords
  });

  const navigation = hasQuery
    ? rankByQuery(source.navigation, query, commandTexts)
    : [...source.navigation];
  const actions = hasQuery
    ? rankByQuery(source.actions, query, commandTexts)
    : [...source.actions];
  const notes = hasQuery
    ? rankByQuery(byRecency(source.notes), query, note => ({
        label: note.title.trim() || options.untitledLabel
      })).slice(0, matchedLimit)
    : byRecency(source.notes).slice(0, recentLimit);

  const sections: PaletteSection[] = [
    {
      id: PALETTE_SECTION_IDS.navigation,
      label: options.sectionLabels.navigation,
      items: navigation.map(commandItem)
    },
    {
      id: PALETTE_SECTION_IDS.notes,
      label: options.sectionLabels.notes,
      items: notes.map(note => noteItem(note, options.untitledLabel))
    },
    {
      id: PALETTE_SECTION_IDS.actions,
      label: options.sectionLabels.actions,
      items: actions.map(commandItem)
    }
  ];
  return sections.filter(section => section.items.length > 0);
}

/** Every item in display order (the keyboard moves through this list). */
export function flattenPaletteItems(
  sections: ReadonlyArray<PaletteSection>
): PaletteItem[] {
  return sections.flatMap(section => section.items);
}

/** Next active index after moving `delta` rows; wraps at both ends. */
export function moveActiveIndex(
  index: number,
  delta: number,
  count: number
): number {
  if (count <= 0) {
    return -1;
  }
  if (index < 0) {
    return delta >= 0 ? 0 : count - 1;
  }
  return (((index + delta) % count) + count) % count;
}

/** Keeps a stored index inside the current list (`-1` when it is empty). */
export function clampActiveIndex(index: number, count: number): number {
  if (count <= 0) {
    return -1;
  }
  return Math.min(Math.max(index, 0), count - 1);
}
