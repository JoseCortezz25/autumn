/**
 * Limits from `docs/contracts/notes-contract.md`. They are duplicated on
 * purpose (the compiled binary is self-contained); `test/contract.test.ts`
 * fails when they drift from `docs/contracts/notes-contract.json`, and the Rust
 * core asserts the same JSON against its own constants.
 */
export const APP_IDENTIFIER = 'com.alfonsochavarro.notacion';
export const DATABASE_FILE_NAME = 'autumn.db';
/** `PRAGMA user_version` this build was written for. Never migrate. */
export const SCHEMA_VERSION = 18;
export const BUSY_TIMEOUT_MS = 5000;

export const MAX_NOTE_TITLE_CHARS = 200;
export const MAX_NOTE_CONTENT_BYTES = 1_048_576;
export const DEFAULT_NOTE_TITLE = 'Untitled';
export const MAX_NOTE_ICON_CHARS = 64;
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
export const DEFAULT_RANDOM_NOTE_ICONS = [
  'rocket-launch',
  'lightbulb',
  'book-open',
  'sparkle',
  'compass',
  'leaf',
  'flame',
  'code',
  'brain',
  'star',
  'planet',
  'palette',
  'coffee',
  'feather',
  'diamond',
  'target',
  'notebook',
  'pencil-line',
  'bookmark-simple',
  'puzzle-piece',
  'sun',
  'moon-stars',
  'mountains',
  'tree',
  'flower-lotus',
  'music-notes',
  'camera',
  'globe',
  'graduation-cap',
  'flask',
  'chart-line-up',
  'terminal-window',
  'git-branch',
  'cpu',
  'folder-notch',
  'briefcase',
  'calendar-blank',
  'clock',
  'heart',
  'crown',
  'magic-wand',
  'lightning',
  'campfire',
  'butterfly',
  'anchor',
  'trophy',
  'shield-check',
  'key'
] as const;

/** Meetings (contract §14); read only by this server. */
export const MAX_MEETING_TITLE_CHARS = MAX_NOTE_TITLE_CHARS;
export const DEFAULT_MEETING_TITLE = 'Meeting';
export const MAX_MEETING_NOTES_BYTES = 262_144;

export const MAX_SEARCH_QUERY_CHARS = 200;
export const MAX_SEARCH_RESULTS = 500;

export const MAX_GROUP_NAME_CHARS = 80;
export const MAX_GROUPS = 500;

/** Wiki-links (contract §9). */
export const MAX_LINKS_PER_NOTE = 1000;
export const MAX_LINK_TARGET_CHARS = MAX_NOTE_TITLE_CHARS;
export const SNIPPET_CHARS_BEFORE = 60;
export const SNIPPET_CHARS_AFTER = 80;
/** Databases inside notes (contract §10). */
export const MAX_DATABASE_NAME_CHARS = 80;
export const MAX_COLUMN_NAME_CHARS = 80;
export const MAX_COLUMNS = 50;
export const MAX_SELECT_OPTIONS = 50;
export const MAX_SELECT_OPTION_CHARS = 80;
export const MAX_TEXT_PROPERTY_CHARS = 1000;
export const MAX_DATABASES_PER_HOST = 20;

/** Deepest neighbourhood `get_note_graph` returns around a note. */
export const MAX_GRAPH_DEPTH = 3;
