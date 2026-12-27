import { randomBytes } from 'node:crypto';
import { AppError } from '../../shared/app-error';
import {
  DEFAULT_NOTE_TITLE,
  DEFAULT_RANDOM_NOTE_ICONS,
  MAX_NOTE_CONTENT_BYTES,
  MAX_NOTE_ICON_CHARS,
  MAX_NOTE_TITLE_CHARS,
  MAX_SEARCH_QUERY_CHARS,
  NOTE_ICON_COLORS,
  RANDOM_NOTE_ICON_COLORS
} from '../../shared/contract';
import {
  countCharacters,
  hasControlCharacters,
  isWellFormedText,
  parseUuid,
  trimWhiteSpace,
  utf8ByteLength
} from '../../shared/text-rules';
import type { GroupId } from '../groups/group-domain';
import type { DatabaseId } from '../databases/database-domain';

/** Canonical lowercase hyphenated UUID of a note. */
export type NoteId = string & { readonly brand: 'NoteId' };
/** Trimmed, bounded note title. */
export type NoteTitle = string & { readonly brand: 'NoteTitle' };
/** Note body as Markdown. Untrusted when rendered. */
export type MarkdownContent = string & { readonly brand: 'MarkdownContent' };
/** Trimmed, bounded search text; empty means "no filter". */
export type SearchQuery = string & { readonly brand: 'SearchQuery' };
/** Lowercase ASCII Phosphor icon slug (1-64 chars). */
export type NoteIcon = string & { readonly brand: 'NoteIcon' };
/** Closed palette color name for a note icon. */
export type NoteIconColor = (typeof NOTE_ICON_COLORS)[number];

export const NOTE_KINDS = ['top_level', 'subpage', 'database_row'] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];

export const NOTE_SORT_FIELDS = [
  'updatedAt',
  'createdAt',
  'title',
  'position'
] as const;
export type NoteSortField = (typeof NOTE_SORT_FIELDS)[number];

export const NOTE_SORT_DIRECTIONS = ['asc', 'desc'] as const;
export type NoteSortDirection = (typeof NOTE_SORT_DIRECTIONS)[number];

export const SEARCH_SCOPES = ['all', 'title', 'content', 'properties'] as const;
export type SearchScope = (typeof SEARCH_SCOPES)[number];

export const SEARCH_MATCH_MODES = ['tokens', 'exact'] as const;
export type SearchMatchMode = (typeof SEARCH_MATCH_MODES)[number];

export interface NoteRef {
  id: NoteId;
  title: string;
}

export interface NoteRelationDatabase {
  id: DatabaseId;
  name: string;
  columnCount: number;
  rowCount: number;
}

export interface NoteRelationMeeting {
  id: string;
  title: string;
  status: string;
  kind: string;
  segmentCount: number;
}

export interface NoteRelations {
  /** Ancestors from root down to the direct parent (empty for top-level notes). */
  ancestors: NoteRef[];
  /** Direct ordinary child pages (`databaseId === null`). */
  children: NoteSummary[];
  /** Databases hosted by this note. */
  databases: NoteRelationDatabase[];
  /** Meetings hosted by this note. */
  meetings: NoteRelationMeeting[];
}

export interface NoteTreeNode {
  id: NoteId;
  title: string;
  groupId: GroupId | null;
  parentId: NoteId | null;
  databaseId: DatabaseId | null;
  pinnedAt: number | null;
  icon: string | null;
  iconColor: string | null;
  childCount: number;
  databases: NoteRelationDatabase[];
  meetings: NoteRelationMeeting[];
  children: NoteTreeNode[];
}

export interface Note {
  id: NoteId;
  title: string;
  content: string;
  groupId: GroupId | null;
  /** Optimistic-concurrency revision; bumped on every title/content change. */
  version: number;
  createdAt: number;
  updatedAt: number;
  /** Host note of the hierarchy; `null` for top-level notes. */
  parentId: NoteId | null;
  /** Database this note is a row of; `null` for ordinary pages. */
  databaseId: DatabaseId | null;
  /** Row values keyed by column id; keys of missing columns are kept. */
  properties: Record<string, unknown>;
  /** When the note was pinned (Unix ms); `null` when it is not pinned. */
  pinnedAt: number | null;
  /** Phosphor icon slug; `null` renders the default note icon. */
  icon: string | null;
  /** Closed palette tint color; `null` renders the default color. */
  iconColor: string | null;
}

export interface NoteSummary {
  id: NoteId;
  title: string;
  groupId: GroupId | null;
  version: number;
  createdAt: number;
  updatedAt: number;
  parentId: NoteId | null;
  databaseId: DatabaseId | null;
  /** When the note was pinned (Unix ms); `null` when it is not pinned. */
  pinnedAt: number | null;
  /** Phosphor icon slug; `null` renders the default note icon. */
  icon: string | null;
  /** Closed palette tint color; `null` renders the default color. */
  iconColor: string | null;
}

/** A note that links to another note (contract §9.5). */
export interface Backlink {
  note: NoteSummary;
  /** Excerpt of the source around its first link to the target. */
  snippet: string;
  /** Number of links from the source to the target. */
  linkCount: number;
}

/** One distinct (source, key) reference; `targetId` is `null` when unresolved. */
export interface NoteGraphLink {
  sourceId: NoteId;
  targetId: NoteId | null;
  targetKey: string;
  /** Target text as first written in the source. */
  targetTitle: string;
}

export interface NoteGraphData {
  notes: NoteSummary[];
  links: NoteGraphLink[];
}

export function parseNoteId(raw: string): NoteId {
  const id = parseUuid(raw);
  if (id === null) {
    throw AppError.validation('The note id is not valid.');
  }
  return id as NoteId;
}

export function parseNoteTitle(raw: string): NoteTitle {
  if (!isWellFormedText(raw)) {
    throw AppError.validation('The note title is not valid text.');
  }
  const trimmed = trimWhiteSpace(raw);
  const length = countCharacters(trimmed);
  if (length === 0) {
    throw AppError.validation('The note title cannot be empty.');
  }
  if (length > MAX_NOTE_TITLE_CHARS) {
    throw AppError.validation(
      `The note title cannot exceed ${MAX_NOTE_TITLE_CHARS} characters.`
    );
  }
  if (hasControlCharacters(trimmed)) {
    throw AppError.validation(
      'The note title cannot contain control characters.'
    );
  }
  return trimmed as NoteTitle;
}

/** Title used on create: `Untitled` when missing or blank. */
export function parseNoteTitleOrDefault(raw: string | undefined): NoteTitle {
  if (raw === undefined || trimWhiteSpace(raw) === '') {
    return DEFAULT_NOTE_TITLE as NoteTitle;
  }
  return parseNoteTitle(raw);
}

export function parseMarkdownContent(raw: string): MarkdownContent {
  if (!isWellFormedText(raw)) {
    throw AppError.validation('The note content is not valid text.');
  }
  if (utf8ByteLength(raw) > MAX_NOTE_CONTENT_BYTES) {
    throw AppError.validation(
      `The note content cannot exceed ${MAX_NOTE_CONTENT_BYTES} bytes.`
    );
  }
  if (raw.includes('\0')) {
    throw AppError.validation(
      'The note content cannot contain NUL characters.'
    );
  }
  return raw as MarkdownContent;
}

export function parseSearchQuery(raw: string): SearchQuery {
  if (!isWellFormedText(raw)) {
    throw AppError.validation('The search text is not valid text.');
  }
  const trimmed = trimWhiteSpace(raw);
  if (countCharacters(trimmed) > MAX_SEARCH_QUERY_CHARS) {
    throw AppError.validation(
      `The search text cannot exceed ${MAX_SEARCH_QUERY_CHARS} characters.`
    );
  }
  return trimmed as SearchQuery;
}

/** `LIKE` pattern with `%`, `_` and `\` escaped (use with `ESCAPE '\'`). */
export function toLikePattern(query: SearchQuery): string {
  return `%${query.replace(/[%_\\]/g, character => `\\${character}`)}%`;
}

export function parseNoteIcon(raw: string): NoteIcon {
  if (!isWellFormedText(raw)) {
    throw AppError.validation('The note icon name is not valid.');
  }
  const trimmed = raw.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > MAX_NOTE_ICON_CHARS ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(trimmed)
  ) {
    throw AppError.validation(
      `The note icon must be 1 to ${MAX_NOTE_ICON_CHARS} lowercase letters, digits, or single hyphens.`
    );
  }
  return trimmed as NoteIcon;
}

const NOTE_ICON_COLOR_SET: ReadonlySet<string> = new Set(NOTE_ICON_COLORS);

export function parseNoteIconColor(raw: string): NoteIconColor {
  if (!NOTE_ICON_COLOR_SET.has(raw)) {
    throw AppError.validation(
      `The note icon color is not valid. Use one of: ${NOTE_ICON_COLORS.join(', ')}.`
    );
  }
  return raw as NoteIconColor;
}

/** Picks a random icon and vibrant tint color for a freshly created note. */
export function randomNoteIcon(): {
  icon: NoteIcon;
  iconColor: NoteIconColor;
} {
  const bytes = randomBytes(8);
  const iconSeed = bytes.readUInt32LE(0);
  const colorSeed = bytes.readUInt32LE(4);
  const icon = DEFAULT_RANDOM_NOTE_ICONS[
    iconSeed % DEFAULT_RANDOM_NOTE_ICONS.length
  ] as NoteIcon;
  const iconColor = RANDOM_NOTE_ICON_COLORS[
    colorSeed % RANDOM_NOTE_ICON_COLORS.length
  ] as NoteIconColor;
  return { icon, iconColor };
}

/**
 * Text appended by `append_to_note`: on a new line unless the note is empty or
 * already ends with a line break.
 */
export function appendText(content: string, text: string): string {
  if (content === '' || content.endsWith('\n')) {
    return content + text;
  }
  return `${content}\n${text}`;
}
