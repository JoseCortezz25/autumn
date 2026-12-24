import { sharedMessages } from '@/shared/i18n/messages';
import { noteMessages } from '@/features/notes/messages';
import {
  FORMATTING_SHORTCUTS,
  formatShortcutKey
} from '@/features/notes/editor/formatting-shortcuts';

/**
 * Single source of truth for the global keyboard shortcuts: the keydown
 * handler matches against this list and the Settings help renders it
 * (together with the editor's formatting shortcuts, defined next to the
 * editor in `formatting-shortcuts.ts`).
 *
 * Bindings match `KeyboardEvent.key` (the character the active layout
 * produces), never `KeyboardEvent.code` (the physical US-QWERTY position):
 * on a Spanish ISO keyboard the physical "Backslash" key types `ç`, and `\`
 * itself needs Option+º.
 */

export const SHORTCUT_IDS = {
  newNote: 'newNote',
  toggleEditorMode: 'toggleEditorMode',
  findInNote: 'findInNote',
  focusSearch: 'focusSearch',
  toggleSidebar: 'toggleSidebar',
  toggleGraph: 'toggleGraph',
  goHome: 'goHome',
  commandPalette: 'commandPalette',
  openSettings: 'openSettings',
  reloadNotes: 'reloadNotes',
  closeTab: 'closeTab',
  switchTab: 'switchTab',
  nextTab: 'nextTab',
  previousTab: 'previousTab',
  reopenClosedTab: 'reopenClosedTab',
  focusLeftPane: 'focusLeftPane',
  focusRightPane: 'focusRightPane',
  moveTabLeft: 'moveTabLeft',
  moveTabRight: 'moveTabRight',
  toggleLeaves: 'toggleLeaves',
  zoomIn: 'zoomIn',
  zoomOut: 'zoomOut',
  resetZoom: 'resetZoom'
} as const;

export type ShortcutId = (typeof SHORTCUT_IDS)[keyof typeof SHORTCUT_IDS];

/**
 * Which modifier a binding needs: `primary` is ⌘ on macOS and Ctrl elsewhere;
 * `control` is the physical Control key on every OS (also on macOS).
 */
export const SHORTCUT_MODIFIERS = {
  primary: 'primary',
  control: 'control'
} as const;

export type ShortcutModifier =
  (typeof SHORTCUT_MODIFIERS)[keyof typeof SHORTCUT_MODIFIERS];

export interface ShortcutBinding {
  /** Lower-case `KeyboardEvent.key` produced together with Cmd/Ctrl. */
  key: string;
  /** Key name shown to people (`B`, `\`, `,`). */
  displayKey: string;
  /** Key name for `aria-keyshortcuts` (`B`, `Backslash`, `Comma`). */
  ariaKey: string;
  /**
   * The character needs Option/AltGr on some layouts (`\` on Spanish ISO is
   * Option+º), so a held Alt key must not block the match.
   */
  allowsAlt?: boolean;
  /** Defaults to `primary`. */
  modifier?: ShortcutModifier;
  /** The chord also holds Shift (`⇧⌘F`); without it, Shift must be up. */
  shift?: boolean;
  /**
   * The chord also holds Option/Alt (`⌥⌘←`). Only for keys whose
   * `KeyboardEvent.key` Option does not change (arrows): on macOS Option+letter
   * types another character.
   */
  alt?: boolean;
}

export interface ShortcutDefinition {
  id: ShortcutId;
  /** First binding is the primary one (tooltips); the rest are alternatives. */
  bindings: ReadonlyArray<ShortcutBinding>;
  /**
   * One help row for a range of bindings (`1–9`) instead of listing each
   * binding in Settings → Shortcuts.
   */
  helpDisplayKey?: string;
}

/**
 * `⌘1`…`⌘8` select the first eight tabs and `⌘9` the last one, as in
 * browsers (`KeyboardEvent.key` is the digit).
 */
const TAB_DIGIT_BINDINGS: ReadonlyArray<ShortcutBinding> = Array.from(
  { length: 9 },
  (_, index) => {
    const digit = String(index + 1);
    return { key: digit, displayKey: digit, ariaKey: digit };
  }
);

/** The `switchTab` digit that selects the last tab. */
export const LAST_TAB_KEY = '9';

/** How many leading tabs have their own digit (`⌘1`…`⌘8`). */
export const NUMBERED_TAB_COUNT = 8;

/** What a `switchTab` keydown selects: a tab index (0-based), the last tab, or nothing. */
export type TabKeyTarget =
  { kind: 'index'; index: number } | { kind: 'last' } | null;

export function tabTargetOfKey(key: string): TabKeyTarget {
  if (key === LAST_TAB_KEY) {
    return { kind: 'last' };
  }
  const index = TAB_DIGIT_BINDINGS.findIndex(binding => binding.key === key);
  return index >= 0 && index < NUMBERED_TAB_COUNT
    ? { kind: 'index', index }
    : null;
}

/**
 * Shift+[ and Shift+] report `{` and `}` on most layouts; some report the
 * unshifted bracket, so both are accepted.
 */
function bracketBindings(
  bracket: '[' | ']',
  shifted: '{' | '}',
  ariaKey: string
): ShortcutBinding[] {
  return [
    { key: shifted, displayKey: bracket, ariaKey, shift: true },
    { key: bracket, displayKey: bracket, ariaKey, shift: true }
  ];
}

function arrowBinding(
  direction: 'left' | 'right',
  shift: boolean
): ShortcutBinding {
  const isLeft = direction === 'left';
  return {
    key: isLeft ? 'arrowleft' : 'arrowright',
    displayKey: isLeft ? '←' : '→',
    ariaKey: isLeft ? 'ArrowLeft' : 'ArrowRight',
    alt: true,
    shift
  };
}

export const APP_SHORTCUTS: ReadonlyArray<ShortcutDefinition> = [
  {
    id: SHORTCUT_IDS.newNote,
    bindings: [{ key: 'n', displayKey: 'N', ariaKey: 'N' }]
  },
  {
    id: SHORTCUT_IDS.toggleEditorMode,
    bindings: [{ key: 'e', displayKey: 'E', ariaKey: 'E' }]
  },
  {
    id: SHORTCUT_IDS.findInNote,
    // Find in the open note (the focused pane's editor in split view). With
    // no note open the app shell falls back to the notes search.
    bindings: [{ key: 'f', displayKey: 'F', ariaKey: 'F' }]
  },
  {
    id: SHORTCUT_IDS.focusSearch,
    // Searching every note is the wider scope, so it adds Shift (as "find in
    // files" does in code editors).
    bindings: [{ key: 'f', displayKey: 'F', ariaKey: 'F', shift: true }]
  },
  {
    id: SHORTCUT_IDS.toggleSidebar,
    // Cmd/Ctrl+S: notes autosave, so "save" is free, and S is reachable on
    // every layout. Cmd/Ctrl+B belongs to the editor (bold). Cmd/Ctrl+\
    // stays as the legacy alternative.
    bindings: [
      { key: 's', displayKey: 'S', ariaKey: 'S' },
      { key: '\\', displayKey: '\\', ariaKey: 'Backslash', allowsAlt: true }
    ]
  },
  {
    id: SHORTCUT_IDS.toggleGraph,
    bindings: [{ key: 'g', displayKey: 'G', ariaKey: 'G' }]
  },
  {
    id: SHORTCUT_IDS.goHome,
    // Cmd+H hides the app on macOS and Cmd+Shift+H is the editor highlight,
    // so Home uses D ("dashboard"): no editor, CodeMirror or default Tauri
    // menu binding uses Cmd/Ctrl+D.
    bindings: [{ key: 'd', displayKey: 'D', ariaKey: 'D' }]
  },
  {
    id: SHORTCUT_IDS.commandPalette,
    // Cmd/Ctrl+K belongs to the editor (insert link), so the palette uses
    // the "quick open" convention, Cmd/Ctrl+P (it also stops WebView2 from
    // opening the print dialog).
    bindings: [{ key: 'p', displayKey: 'P', ariaKey: 'P' }]
  },
  {
    id: SHORTCUT_IDS.openSettings,
    bindings: [{ key: ',', displayKey: ',', ariaKey: 'Comma' }]
  },
  {
    id: SHORTCUT_IDS.reloadNotes,
    // Cmd/Ctrl+R would reload the webview; the capture listener prevents it.
    bindings: [{ key: 'r', displayKey: 'R', ariaKey: 'R' }]
  },
  {
    id: SHORTCUT_IDS.closeTab,
    // The macOS menu drops its Cmd+W "Close Window" key equivalent so the
    // webview receives it (`src-tauri/src/app_menu.rs`). With no active tab
    // it does nothing: it never closes the window.
    bindings: [{ key: 'w', displayKey: 'W', ariaKey: 'W' }]
  },
  {
    id: SHORTCUT_IDS.switchTab,
    bindings: TAB_DIGIT_BINDINGS,
    helpDisplayKey: '1–9'
  },
  {
    id: SHORTCUT_IDS.nextTab,
    // ⇧⌘] / ⇧⌘[ (browsers, Finder). The editors bind ⌘] and ⌘[ (indent)
    // without Shift, so they keep those. Ctrl+Tab is the cross-app classic.
    bindings: [
      ...bracketBindings(']', '}', 'BracketRight'),
      {
        key: 'tab',
        displayKey: 'Tab',
        ariaKey: 'Tab',
        modifier: SHORTCUT_MODIFIERS.control
      }
    ]
  },
  {
    id: SHORTCUT_IDS.previousTab,
    bindings: [
      ...bracketBindings('[', '{', 'BracketLeft'),
      {
        key: 'tab',
        displayKey: 'Tab',
        ariaKey: 'Tab',
        modifier: SHORTCUT_MODIFIERS.control,
        shift: true
      }
    ]
  },
  {
    id: SHORTCUT_IDS.reopenClosedTab,
    bindings: [{ key: 't', displayKey: 'T', ariaKey: 'T', shift: true }]
  },
  {
    id: SHORTCUT_IDS.focusLeftPane,
    // ⌥⌘←/→: no editor binds them. Ctrl+Shift+←/→ would collide with
    // CodeMirror's syntax selection on macOS.
    bindings: [arrowBinding('left', false)]
  },
  {
    id: SHORTCUT_IDS.focusRightPane,
    bindings: [arrowBinding('right', false)]
  },
  {
    id: SHORTCUT_IDS.moveTabLeft,
    // Without a split it opens the tab in a new split on that side; with one,
    // moving the tab out of its pane merges the split.
    bindings: [arrowBinding('left', true)]
  },
  {
    id: SHORTCUT_IDS.moveTabRight,
    bindings: [arrowBinding('right', true)]
  },
  {
    id: SHORTCUT_IDS.toggleLeaves,
    // Physical Control on every OS. On macOS CodeMirror binds Ctrl-L to
    // `selectLine`; the capture listener stops the event before it.
    bindings: [
      {
        key: 'l',
        displayKey: 'L',
        ariaKey: 'L',
        modifier: SHORTCUT_MODIFIERS.control
      }
    ]
  },
  {
    id: SHORTCUT_IDS.zoomIn,
    // Accepts `+` (unshifted on ISO layouts and numpad, shifted on US-QWERTY)
    // and `=` (unshifted on US-QWERTY), matching standard desktop/browser zoom.
    bindings: [
      { key: '+', displayKey: '+', ariaKey: 'Plus' },
      { key: '+', displayKey: '+', ariaKey: 'Plus', shift: true },
      { key: '=', displayKey: '+', ariaKey: 'Equal' }
    ],
    helpDisplayKey: '+'
  },
  {
    id: SHORTCUT_IDS.zoomOut,
    bindings: [
      { key: '-', displayKey: '-', ariaKey: 'Minus' },
      { key: '_', displayKey: '-', ariaKey: 'Minus', shift: true }
    ],
    helpDisplayKey: '-'
  },
  {
    id: SHORTCUT_IDS.resetZoom,
    bindings: [{ key: '0', displayKey: '0', ariaKey: '0' }]
  }
];

/** The subset of `KeyboardEvent` the matcher reads (testable without a DOM). */
export interface ShortcutKeyEvent {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing: boolean;
}

export function isMacPlatform(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad/.test(navigator.userAgent)
  );
}

export function isWindowsPlatform(): boolean {
  return (
    typeof navigator !== 'undefined' && /Windows NT/.test(navigator.userAgent)
  );
}

/** `⌘` on macOS, `Ctrl+` elsewhere. */
export function modifierLabel(isMac: boolean): string {
  return isMac ? '⌘' : 'Ctrl+';
}

/** Whether the binding shows macOS symbols (`⇧⌘`) rather than `Ctrl+Shift+`. */
function usesCommandSymbol(binding: ShortcutBinding, isMac: boolean): boolean {
  return isMac && binding.modifier !== SHORTCUT_MODIFIERS.control;
}

/** The binding's modifiers as key caps (`['⇧', '⌘']`, `['Ctrl', 'Shift']`). */
function modifierCaps(binding: ShortcutBinding, isMac: boolean): string[] {
  const isCommand = usesCommandSymbol(binding, isMac);
  // macOS lists modifiers ⌃⌥⇧⌘; elsewhere Ctrl comes first.
  if (isCommand) {
    return [
      ...(binding.alt ? ['⌥'] : []),
      ...(binding.shift ? ['⇧'] : []),
      '⌘'
    ];
  }
  return [
    'Ctrl',
    ...(binding.alt ? ['Alt'] : []),
    ...(binding.shift ? ['Shift'] : [])
  ];
}

/** The binding's modifiers as shown to people (`⌘`, `⇧⌘`, `Ctrl+Shift+`). */
function bindingModifierLabel(
  binding: ShortcutBinding,
  isMac: boolean
): string {
  const caps = modifierCaps(binding, isMac);
  return usesCommandSymbol(binding, isMac)
    ? caps.join('')
    : `${caps.join('+')}+`;
}

/** Whether the binding's modifier is Control on this platform. */
function usesControl(binding: ShortcutBinding, isMac: boolean): boolean {
  return binding.modifier === SHORTCUT_MODIFIERS.control || !isMac;
}

function matchesBinding(
  event: ShortcutKeyEvent,
  binding: ShortcutBinding,
  isMac: boolean
): boolean {
  const isControl = usesControl(binding, isMac);
  const hasModifier = isControl ? event.ctrlKey : event.metaKey;
  // A held foreign modifier means a different chord (e.g. Ctrl+Cmd+…).
  const hasForeignModifier = isControl ? event.metaKey : event.ctrlKey;
  if (
    !hasModifier ||
    hasForeignModifier ||
    event.shiftKey !== Boolean(binding.shift)
  ) {
    return false;
  }
  if (binding.alt ? !event.altKey : event.altKey && !binding.allowsAlt) {
    return false;
  }
  return event.key.toLowerCase() === binding.key;
}

/** The shortcut this keydown triggers, or `null`. */
export function matchShortcut(
  event: ShortcutKeyEvent,
  isMac: boolean,
  shortcuts: ReadonlyArray<ShortcutDefinition> = APP_SHORTCUTS
): ShortcutId | null {
  if (event.isComposing) {
    return null;
  }
  const match = shortcuts.find(shortcut =>
    shortcut.bindings.some(binding => matchesBinding(event, binding, isMac))
  );
  return match ? match.id : null;
}

function definitionOf(id: ShortcutId): ShortcutDefinition {
  const definition = APP_SHORTCUTS.find(shortcut => shortcut.id === id);
  if (!definition) {
    throw new Error(`Unknown shortcut: ${id}`);
  }
  return definition;
}

export function formatBinding(
  binding: ShortcutBinding,
  isMac: boolean
): string {
  return `${bindingModifierLabel(binding, isMac)}${binding.displayKey}`;
}

/** Primary binding as separate key caps (`['⌘', 'N']`, `['Ctrl', 'N']`). */
export function shortcutKeyCaps(id: ShortcutId, isMac: boolean): string[] {
  const [primary] = definitionOf(id).bindings;
  return primary ? [...modifierCaps(primary, isMac), primary.displayKey] : [];
}

/** Primary binding, formatted for tooltips (`⌘B`, `Ctrl+B`). */
export function shortcutLabel(id: ShortcutId, isMac: boolean): string {
  const [primary] = definitionOf(id).bindings;
  return primary ? formatBinding(primary, isMac) : '';
}

/** Drops repeats (two bindings of one key, such as `}` and `]`, look alike). */
function unique(values: ReadonlyArray<string>): string[] {
  return [...new Set(values)];
}

/** Every binding as an `aria-keyshortcuts` value (`Meta+B Meta+Shift+F`). */
export function ariaKeyShortcuts(id: ShortcutId, isMac: boolean): string {
  return unique(
    definitionOf(id).bindings.map(
      binding =>
        `${usesControl(binding, isMac) ? 'Control' : 'Meta'}+${
          binding.alt ? 'Alt+' : ''
        }${binding.shift ? 'Shift+' : ''}${binding.ariaKey}`
    )
  ).join(' ');
}

export interface ShortcutHelpEntry {
  id: string;
  label: string;
  /** Formatted bindings, primary first. */
  keys: string[];
}

export interface ShortcutHelpGroup {
  id: 'app' | 'formatting';
  title: string;
  entries: ShortcutHelpEntry[];
}

/** Grouped rows for the Settings "Keyboard shortcuts" section. */
export function describeShortcuts(isMac: boolean): ShortcutHelpGroup[] {
  const groups = sharedMessages.shortcuts.groups;
  return [
    {
      id: 'app',
      title: groups.app,
      entries: APP_SHORTCUTS.map(shortcut => ({
        id: shortcut.id,
        label: sharedMessages.shortcuts.actions[shortcut.id],
        keys: shortcut.helpDisplayKey
          ? [`${modifierLabel(isMac)}${shortcut.helpDisplayKey}`]
          : unique(
              shortcut.bindings.map(binding => formatBinding(binding, isMac))
            )
      }))
    },
    {
      id: 'formatting',
      title: groups.formatting,
      entries: FORMATTING_SHORTCUTS.map(shortcut => ({
        id: shortcut.id,
        label: noteMessages.formatting.actions[shortcut.id],
        keys: [formatShortcutKey(shortcut.key, isMac)]
      }))
    }
  ];
}
