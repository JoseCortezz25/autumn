import catalogData from '../data/note-icon-catalog.json';

export const NOTE_ICON_COLORS = [
  'default',
  'gray',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'pink',
  'red'
] as const;

export type NoteIconColor = (typeof NOTE_ICON_COLORS)[number];

export const RANDOM_NOTE_ICON_COLORS = [
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'pink',
  'red'
] as const;

export const DEFAULT_NOTE_ICON_ID = 'file-text';

export interface NoteIconEntry {
  id: string;
  category: string;
  keywords: ReadonlyArray<string>;
  bg: ReadonlyArray<string>;
  fg: ReadonlyArray<string>;
}

export interface NoteIconCategory {
  id: string;
  icons: ReadonlyArray<NoteIconEntry>;
}

interface RawCatalog {
  viewBox: string;
  categories: ReadonlyArray<{
    id: string;
    icons: ReadonlyArray<{
      id: string;
      keywords: ReadonlyArray<string>;
      bg: ReadonlyArray<string>;
      fg: ReadonlyArray<string>;
    }>;
  }>;
}

const rawCatalog = catalogData as RawCatalog;

export const NOTE_ICON_VIEW_BOX = rawCatalog.viewBox;

export const NOTE_ICON_CATEGORIES: ReadonlyArray<NoteIconCategory> =
  rawCatalog.categories.map(category => ({
    id: category.id,
    icons: category.icons.map(icon => ({
      ...icon,
      category: category.id
    }))
  }));

export const ALL_NOTE_ICONS: ReadonlyArray<NoteIconEntry> =
  NOTE_ICON_CATEGORIES.flatMap(category => category.icons);

const iconsById = new Map<string, NoteIconEntry>();
for (const entry of ALL_NOTE_ICONS) {
  iconsById.set(entry.id, entry);
}

const DEFAULT_ICON_ENTRY: NoteIconEntry =
  iconsById.get(DEFAULT_NOTE_ICON_ID) ?? ALL_NOTE_ICONS[0]!;

const NOTE_ICON_COLOR_SET: ReadonlySet<string> = new Set(NOTE_ICON_COLORS);

const RECENT_STORAGE_KEY = 'autumn.note.icons.recents';
const MAX_RECENT_ICONS = 14;

/** Returns the catalog entry for `id`, or `null` when unknown/unset. */
export function getNoteIconEntry(
  id: string | null | undefined
): NoteIconEntry | null {
  if (!id) {
    return null;
  }
  return iconsById.get(id) ?? null;
}

/** Returns the catalog entry for `id`, falling back to the default note icon. */
export function resolveNoteIconEntry(
  id: string | null | undefined
): NoteIconEntry {
  return getNoteIconEntry(id) ?? DEFAULT_ICON_ENTRY;
}

/** Validates a stored color, falling back to `'default'` when unknown/unset. */
export function resolveNoteIconColor(
  color: string | null | undefined
): NoteIconColor {
  if (color && NOTE_ICON_COLOR_SET.has(color)) {
    return color as NoteIconColor;
  }
  return 'default';
}

/** Human-readable name of an icon slug (`rocket-launch` -> `rocket launch`). */
export function noteIconLabel(id: string): string {
  return id.replace(/-/g, ' ');
}

/**
 * Filters icons by optional category and multi-word search query across both
 * icon names and curated keywords.
 */
export function filterNoteIcons(
  query: string,
  categoryId: string | null = null
): ReadonlyArray<NoteIconEntry> {
  const pool =
    categoryId === null
      ? ALL_NOTE_ICONS
      : (NOTE_ICON_CATEGORIES.find(category => category.id === categoryId)
          ?.icons ?? []);

  const words = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(word => word !== '');

  if (words.length === 0) {
    return pool;
  }

  return pool.filter(entry => {
    const haystack =
      `${entry.id.replace(/-/g, ' ')} ${entry.keywords.join(' ')}`.toLowerCase();
    return words.every(word => haystack.includes(word));
  });
}

/** Picks a random catalog icon and vibrant tint color, avoiding `excludeId` when possible. */
export function pickRandomNoteIcon(excludeId?: string | null): {
  icon: string;
  iconColor: NoteIconColor;
} {
  const candidates =
    excludeId && ALL_NOTE_ICONS.length > 1
      ? ALL_NOTE_ICONS.filter(entry => entry.id !== excludeId)
      : ALL_NOTE_ICONS;
  const iconEntry =
    candidates[Math.floor(Math.random() * candidates.length)] ??
    DEFAULT_ICON_ENTRY;
  const iconColor =
    RANDOM_NOTE_ICON_COLORS[
      Math.floor(Math.random() * RANDOM_NOTE_ICON_COLORS.length)
    ] ?? 'blue';
  return { icon: iconEntry.id, iconColor };
}

/** Recently selected note icon slugs (most recent first). */
export function readRecentNoteIcons(): ReadonlyArray<string> {
  try {
    const raw = window.localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item): item is string => typeof item === 'string' && iconsById.has(item)
    );
  } catch {
    return [];
  }
}

/** Records a chosen icon slug at the front of the recents list. */
export function rememberNoteIcon(id: string): ReadonlyArray<string> {
  if (!iconsById.has(id)) {
    return readRecentNoteIcons();
  }
  const next = [id, ...readRecentNoteIcons().filter(item => item !== id)].slice(
    0,
    MAX_RECENT_ICONS
  );
  try {
    window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage quota or restricted mode; keep in-memory result.
  }
  return next;
}
