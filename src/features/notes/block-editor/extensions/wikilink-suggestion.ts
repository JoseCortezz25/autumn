import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { rankTitleCompletions } from '../../model/link-completion';
import type { LinkTitleEntry } from '../../model/link-resolution';
import { markdownSyncKey } from './markdown-sync';
import { BLOCK_MARKS, BLOCK_NODES } from './block-schema';
import { SuggestionMenu } from './suggestion-menu';
import { currentLinkIndex } from './wikilink-node';

/**
 * `[[` autocomplete, as in the Live editor: typing `[[` opens a list of note
 * titles (ranked by `rankTitleCompletions`, at most 50), filtered as you
 * type; `↑`/`↓` move (wrapping), `PageUp`/`PageDown` jump, Enter or a click
 * inserts the link, Escape closes and leaves the text. Typing `|`, `[`, `]`
 * or a line break closes it. Never inside code. Picking a title replaces
 * `[[query` (and a `]]` right after the caret) with a wiki-link chip.
 */

interface ActiveSuggestion {
  /** Position of the first `[` of `[[`. */
  from: number;
  /** The caret. */
  to: number;
  query: string;
  selected: number;
}

interface SuggestionState {
  active: ActiveSuggestion | null;
}

type SuggestionMeta =
  { type: 'close' } | { type: 'open' } | { type: 'select'; index: number };

export const wikilinkSuggestionKey = new PluginKey<SuggestionState>(
  'wikilinkSuggestion'
);

/** `[[query` right before the caret; atoms and line breaks stop it. */
const QUERY_PATTERN = /\[\[([^[\]|\n￼]*)$/;

/** Rows a page key moves. */
const PAGE_STEP = 8;

/** The `[[query` before the caret, when autocomplete may run there. */
export function suggestionAt(
  state: EditorState
): Omit<ActiveSuggestion, 'selected'> | null {
  const { selection } = state;
  if (!selection.empty || !(selection instanceof TextSelection)) {
    return null;
  }
  const { $from } = selection;
  const parent = $from.parent;
  if (
    !parent.isTextblock ||
    parent.type.spec.code ||
    !parent.type.contentMatch.matchType(
      state.schema.nodes[BLOCK_NODES.wikilink]
    )
  ) {
    return null;
  }
  const isInCode = [...$from.marks(), ...($from.nodeBefore?.marks ?? [])].some(
    mark => mark.type.name === BLOCK_MARKS.code
  );
  if (isInCode) {
    return null;
  }
  const before = parent.textBetween(0, $from.parentOffset, '\n', '￼');
  const match = QUERY_PATTERN.exec(before);
  if (!match) {
    return null;
  }
  return {
    from: $from.start() + match.index,
    to: $from.pos,
    query: match[1]
  };
}

/** Titles offered for the active suggestion. */
export function suggestionTitles(
  state: EditorState,
  active: ActiveSuggestion
): LinkTitleEntry[] {
  return rankTitleCompletions(
    currentLinkIndex(state).titles,
    active.query,
    entry => entry.title
  );
}

export function activeSuggestion(state: EditorState): ActiveSuggestion | null {
  return wikilinkSuggestionKey.getState(state)?.active ?? null;
}

/** A transaction that typed into the note (not a load or external reload). */
function isTyping(transaction: Transaction): boolean {
  return (
    transaction.docChanged &&
    !transaction.getMeta('preventUpdate') &&
    !transaction.getMeta(markdownSyncKey)
  );
}

function applySuggestion(
  transaction: Transaction,
  previous: SuggestionState,
  _oldState: EditorState,
  state: EditorState
): SuggestionState {
  const meta = transaction.getMeta(wikilinkSuggestionKey) as
    SuggestionMeta | undefined;
  if (meta?.type === 'close') {
    return { active: null };
  }
  if (meta?.type === 'select') {
    return previous.active
      ? { active: { ...previous.active, selected: meta.index } }
      : previous;
  }
  const found = suggestionAt(state);
  if (!found) {
    return { active: null };
  }
  const prior = previous.active;
  const isSameRun =
    prior !== null && transaction.mapping.map(prior.from) === found.from;
  if (meta?.type === 'open' || isTyping(transaction)) {
    return {
      active: {
        ...found,
        selected: isSameRun && prior.query === found.query ? prior.selected : 0
      }
    };
  }
  // Moving the caret keeps an open list while it stays in the same `[[`.
  return isSameRun
    ? { active: { ...found, selected: prior.selected } }
    : {
        active: null
      };
}

/** Inserts the link for `title` in place of `[[query` (and a following `]]`). */
export function insertWikilinkTitle(
  view: EditorView,
  active: ActiveSuggestion,
  title: string
): void {
  const { state } = view;
  const type = state.schema.nodes[BLOCK_NODES.wikilink];
  const $to = state.doc.resolve(active.to);
  const after = $to.parent.textBetween(
    $to.parentOffset,
    Math.min($to.parent.content.size, $to.parentOffset + 2),
    '\n',
    '￼'
  );
  const end = after === ']]' ? active.to + 2 : active.to;
  const node = type.create({ target: title, alias: null });
  const transaction = state.tr.replaceWith(active.from, end, node);
  transaction.setSelection(
    TextSelection.create(transaction.doc, active.from + node.nodeSize)
  );
  const meta: SuggestionMeta = { type: 'close' };
  view.dispatch(
    transaction.setMeta(wikilinkSuggestionKey, meta).scrollIntoView()
  );
}

function dispatchMeta(view: EditorView, meta: SuggestionMeta): void {
  view.dispatch(view.state.tr.setMeta(wikilinkSuggestionKey, meta));
}

function handleKey(view: EditorView, event: KeyboardEvent): boolean {
  const { state } = view;
  if (
    event.key === ' ' &&
    event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    suggestionAt(state)
  ) {
    dispatchMeta(view, { type: 'open' });
    return true;
  }
  const active = activeSuggestion(state);
  if (!active || event.metaKey || event.ctrlKey || event.altKey) {
    return false;
  }
  const titles = suggestionTitles(state, active);
  if (event.key === 'Escape') {
    dispatchMeta(view, { type: 'close' });
    return true;
  }
  if (titles.length === 0) {
    return false;
  }
  const last = titles.length - 1;
  const select = (index: number) => {
    dispatchMeta(view, { type: 'select', index });
    return true;
  };
  switch (event.key) {
    case 'ArrowDown':
      return select(active.selected >= last ? 0 : active.selected + 1);
    case 'ArrowUp':
      return select(active.selected <= 0 ? last : active.selected - 1);
    case 'PageDown':
      return select(Math.min(last, active.selected + PAGE_STEP));
    case 'PageUp':
      return select(Math.max(0, active.selected - PAGE_STEP));
    case 'Enter': {
      if (event.isComposing) {
        return false;
      }
      const entry = titles[active.selected];
      if (!entry) {
        return false;
      }
      insertWikilinkTitle(view, active, entry.title);
      return true;
    }
    default:
      return false;
  }
}

export const WikilinkSuggestion = Extension.create({
  name: 'wikilinkSuggestion',

  // Its keys (arrows, Enter, Escape) win over the list and formatting keys
  // while the list is open.
  priority: 1100,

  addProseMirrorPlugins() {
    return [
      new Plugin<SuggestionState>({
        key: wikilinkSuggestionKey,
        state: {
          init: () => ({ active: null }),
          apply: applySuggestion
        },
        props: {
          handleKeyDown: handleKey,
          handleDOMEvents: {
            blur: view => {
              if (activeSuggestion(view.state)) {
                dispatchMeta(view, { type: 'close' });
              }
              return false;
            }
          },
          attributes: (state): Record<string, string> => {
            const active = activeSuggestion(state);
            return active && suggestionTitles(state, active).length > 0
              ? { 'aria-autocomplete': 'list', 'aria-expanded': 'true' }
              : { 'aria-autocomplete': 'list' };
          }
        },
        view: view => {
          const menu = new SuggestionMenu(view, index => {
            const active = activeSuggestion(view.state);
            const entry = active
              ? suggestionTitles(view.state, active)[index]
              : undefined;
            if (active && entry) {
              insertWikilinkTitle(view, active, entry.title);
            }
          });
          let shownKey: string | null = null;
          let shownItems: ReadonlyArray<{ label: string }> = [];
          const render = () => {
            const active = activeSuggestion(view.state);
            const titles = active ? suggestionTitles(view.state, active) : [];
            if (!active || titles.length === 0) {
              // Only clears what it set: the `/` menu shares these attributes.
              if (shownKey !== null) {
                shownKey = null;
                view.dom.removeAttribute('aria-activedescendant');
                view.dom.removeAttribute('aria-controls');
                menu.hide();
              }
              return;
            }
            const key = JSON.stringify(titles.map(entry => entry.id));
            if (key !== shownKey) {
              shownKey = key;
              shownItems = titles.map(entry => ({ label: entry.title }));
            }
            menu.show(shownItems, active.selected, active.from + 2);
            view.dom.setAttribute('aria-controls', menu.listId);
            view.dom.setAttribute(
              'aria-activedescendant',
              menu.optionId(active.selected)
            );
          };
          return {
            update: render,
            destroy: () => menu.destroy()
          };
        }
      })
    ];
  }
});
