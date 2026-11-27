/**
 * Single source of truth for the editor's formatting shortcuts: the
 * CodeMirror keymap binds these keys, the selection toolbar shows them in
 * tooltips, and Settings → Shortcuts lists them (via `src/app/app-shortcuts`).
 *
 * Keys use CodeMirror notation. CodeMirror matches the produced character
 * first and falls back to the physical US key for Cmd/Ctrl chords, so
 * `Mod-Shift-7` also works on a Spanish ISO layout (where Shift+7 types `/`)
 * and `Mod-Alt-1` works although Option+1 types `¡`/`|` on macOS. No binding
 * needs Option to produce its character. Cmd+E (raw/live), Cmd+S/\ (sidebar),
 * Cmd+F (find in note), Cmd+Shift+F (search notes) and Cmd+N/G/D/P/, stay
 * app-wide and are never bound here.
 */

export const FORMATTING_SHORTCUT_IDS = {
  bold: 'bold',
  italic: 'italic',
  strike: 'strike',
  underline: 'underline',
  code: 'code',
  highlight: 'highlight',
  link: 'link',
  heading1: 'heading1',
  heading2: 'heading2',
  heading3: 'heading3',
  bulletList: 'bulletList',
  orderedList: 'orderedList',
  taskList: 'taskList',
  quote: 'quote',
  toggleTask: 'toggleTask',
  focusToolbar: 'focusToolbar',
  slashMenu: 'slashMenu'
} as const;

export type FormattingShortcutId =
  (typeof FORMATTING_SHORTCUT_IDS)[keyof typeof FORMATTING_SHORTCUT_IDS];

export interface FormattingShortcut {
  id: FormattingShortcutId;
  /** CodeMirror key (`Mod-Shift-x`); `/` is typed, not a chord. */
  key: string;
}

const ids = FORMATTING_SHORTCUT_IDS;

export const FORMATTING_SHORTCUTS: ReadonlyArray<FormattingShortcut> = [
  { id: ids.bold, key: 'Mod-b' },
  { id: ids.italic, key: 'Mod-i' },
  { id: ids.strike, key: 'Mod-Shift-x' },
  { id: ids.underline, key: 'Mod-u' },
  { id: ids.code, key: 'Mod-Shift-c' },
  { id: ids.highlight, key: 'Mod-Shift-h' },
  { id: ids.link, key: 'Mod-k' },
  { id: ids.heading1, key: 'Mod-Alt-1' },
  { id: ids.heading2, key: 'Mod-Alt-2' },
  { id: ids.heading3, key: 'Mod-Alt-3' },
  { id: ids.bulletList, key: 'Mod-Shift-8' },
  { id: ids.orderedList, key: 'Mod-Shift-7' },
  { id: ids.taskList, key: 'Mod-Shift-9' },
  { id: ids.quote, key: 'Mod-Shift-.' },
  { id: ids.toggleTask, key: 'Mod-Enter' },
  { id: ids.focusToolbar, key: 'Alt-F10' },
  { id: ids.slashMenu, key: '/' }
];

export function isApplePlatform(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad/.test(navigator.userAgent)
  );
}

interface ParsedKey {
  hasMod: boolean;
  hasShift: boolean;
  hasAlt: boolean;
  name: string;
}

function parseKey(key: string): ParsedKey {
  const parts = key.length > 1 ? key.split('-') : [key];
  // `Mod-Shift--` would split into an empty part; no binding uses it.
  const name = parts[parts.length - 1];
  const modifiers = new Set(parts.slice(0, -1));
  return {
    hasMod: modifiers.has('Mod'),
    hasShift: modifiers.has('Shift'),
    hasAlt: modifiers.has('Alt'),
    name
  };
}

const ARROW_NAMES: Record<string, string> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→'
};

function displayName(name: string, isMac: boolean): string {
  if (name === 'Enter') {
    return isMac ? '↩' : 'Enter';
  }
  return name.length === 1 ? name.toUpperCase() : (ARROW_NAMES[name] ?? name);
}

/** `⇧⌘X` on macOS (⌃⌥⇧⌘ order), `Ctrl+Shift+X` elsewhere. */
export function formatShortcutKey(key: string, isMac: boolean): string {
  const parsed = parseKey(key);
  const name = displayName(parsed.name, isMac);
  if (isMac) {
    return `${parsed.hasAlt ? '⌥' : ''}${parsed.hasShift ? '⇧' : ''}${
      parsed.hasMod ? '⌘' : ''
    }${name}`;
  }
  return [
    parsed.hasMod ? 'Ctrl' : '',
    parsed.hasAlt ? 'Alt' : '',
    parsed.hasShift ? 'Shift' : '',
    name
  ]
    .filter(Boolean)
    .join('+');
}

const ARIA_KEY_NAMES: Record<string, string> = {
  '.': 'Period',
  '/': 'Slash'
};

/** `aria-keyshortcuts` value (`Meta+Shift+X`, `Control+Alt+1`). */
export function ariaShortcutKey(key: string, isMac: boolean): string {
  const parsed = parseKey(key);
  const name =
    ARIA_KEY_NAMES[parsed.name] ??
    (parsed.name.length === 1 ? parsed.name.toUpperCase() : parsed.name);
  return [
    parsed.hasMod ? (isMac ? 'Meta' : 'Control') : '',
    parsed.hasAlt ? 'Alt' : '',
    parsed.hasShift ? 'Shift' : '',
    name
  ]
    .filter(Boolean)
    .join('+');
}

export function formattingShortcutKey(id: FormattingShortcutId): string {
  return FORMATTING_SHORTCUTS.find(shortcut => shortcut.id === id)?.key ?? '';
}

export function formattingShortcutLabel(
  id: FormattingShortcutId,
  isMac: boolean
): string {
  return formatShortcutKey(formattingShortcutKey(id), isMac);
}
