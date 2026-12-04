import { Extension } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import { EditorState as SourceState } from '@codemirror/state';
import { Fragment } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import type { Node as ProseMirrorNode, ResolvedPos } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { iconPath } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import { slashDetail } from '../../editor/formatting-commands';
import {
  insertCallout,
  insertHorizontalRule,
  insertTable,
  insertTableOfContents
} from '../../editor/formatting-transforms';
import type { FormattingEdit } from '../../editor/formatting-transforms';
import { isApplePlatform } from '../../editor/formatting-shortcuts';
import {
  SLASH_COMMANDS,
  SLASH_COMMAND_IDS,
  SLASH_PATTERN
} from '../../editor/slash-commands';
import type { SlashCommandId } from '../../editor/slash-commands';
import { markdownToNodes } from '../block-editor-commands';
import { rankOptions } from '../slash-menu-ranking';
import type { BlockEditorRuntime } from './block-editor-runtime';
import { HEADLESS_BLOCK_EDITOR_RUNTIME } from './block-editor-runtime';
import { BLOCK_MARKS, BLOCK_NODES } from './block-schema';
import { COLUMN_COMMAND_IDS, columnCountOf } from './columns-node';
import type { ColumnCommandId } from './columns-node';
import { markdownSyncKey } from './markdown-sync';
import { SuggestionMenu } from './suggestion-menu';
import type { SuggestionMenuItem } from './suggestion-menu';
import { wikilinkSuggestionKey } from './wikilink-suggestion';

/**
 * The `/` block menu, as in the Live editor: typing `/` on a line that holds
 * nothing else (spaces before it allowed, nothing after the caret, not in
 * code, a list, a quote or a heading; at the top level or in a column)
 * opens the 15 commands, then "2 columns" … "5 columns" (not in a column),
 * each with its icon; letters,
 * digits and `-` filter them with CodeMirror's ranking
 * (`slash-menu-ranking.ts`, matched letters highlighted, shortcuts on the
 * right); any other character closes the menu. `↑`/`↓` move (wrapping),
 * `PageUp`/`PageDown` jump, Enter or a click applies, Escape closes and
 * leaves the text, `Ctrl+Space` reopens it. Applying removes the `/query`
 * and makes the block in one undo step, writing the Markdown Live writes.
 */

export interface SlashQuery {
  /** Start of the line (its leading spaces are removed with the query). */
  lineStart: number;
  /** Position of the `/` (the line start when the menu has no `/`). */
  from: number;
  /** The caret. */
  to: number;
  /** End of the line (only spaces after the caret). */
  lineEnd: number;
  query: string;
  /**
   * Opened on an empty line without a `/` (the block handle's "+"): the
   * letters typed on the line filter the menu.
   */
  isLineMenu?: boolean;
}

interface ActiveSlash extends SlashQuery {
  selected: number;
}

interface SlashState {
  active: ActiveSlash | null;
}

type SlashMeta =
  | { type: 'close' }
  | { type: 'open' }
  | { type: 'openOnLine'; lineStart: number }
  | { type: 'select'; index: number };

export const slashMenuKey = new PluginKey<SlashState>('slashMenu');

/** Rows a page key moves. */
const PAGE_STEP = 8;

/** Whether `$position` is in a paragraph of the top level or of a column. */
function isBlockLine($position: ResolvedPos): boolean {
  return (
    $position.parent.type.name === BLOCK_NODES.paragraph &&
    ($position.depth === 1 ||
      ($position.depth === 3 &&
        $position.node(2).type.name === BLOCK_NODES.column))
  );
}

/** Whether `$position` is inside a column (column commands are not offered there). */
function isInColumn($position: ResolvedPos): boolean {
  for (let depth = $position.depth; depth > 0; depth -= 1) {
    if ($position.node(depth).type.name === BLOCK_NODES.column) {
      return true;
    }
  }
  return false;
}

/** The `/query` before the caret, when the menu may open there. */
export function slashQueryAt(state: EditorState): SlashQuery | null {
  const { selection } = state;
  if (!selection.empty || !(selection instanceof TextSelection)) {
    return null;
  }
  const { $from } = selection;
  const block = $from.parent;
  if (!isBlockLine($from)) {
    return null;
  }
  if ($from.marks().some(mark => mark.type.name === BLOCK_MARKS.code)) {
    return null;
  }
  const before = block.textBetween(0, $from.parentOffset, '\n', '￼');
  const after = block.textBetween(
    $from.parentOffset,
    block.content.size,
    '\n',
    '￼'
  );
  const match = SLASH_PATTERN.exec(before);
  if (!match || after.trim() !== '') {
    return null;
  }
  const start = $from.start();
  return {
    lineStart: start,
    from: $from.pos - match[1].length - 1,
    to: $from.pos,
    lineEnd: start + block.content.size,
    query: match[1]
  };
}

/** A query typed on a line menu: letters, digits and `-` only. */
const LINE_QUERY_PATTERN = /^[\p{L}\p{N}-]*$/u;

/**
 * The query of a menu opened on the empty line whose content starts at
 * `lineStart`: what is typed on it, while the caret is at its end.
 */
function lineQueryAt(state: EditorState, lineStart: number): SlashQuery | null {
  const { selection } = state;
  if (!selection.empty || !(selection instanceof TextSelection)) {
    return null;
  }
  const { $from } = selection;
  const block = $from.parent;
  if (!isBlockLine($from) || $from.start() !== lineStart) {
    return null;
  }
  const before = block.textBetween(0, $from.parentOffset, '\n', '￼');
  const after = block.textBetween(
    $from.parentOffset,
    block.content.size,
    '\n',
    '￼'
  );
  if (!LINE_QUERY_PATTERN.test(before) || after.trim() !== '') {
    return null;
  }
  return {
    lineStart,
    from: lineStart,
    to: $from.pos,
    lineEnd: lineStart + block.content.size,
    query: before,
    isLineMenu: true
  };
}

/**
 * Opens the `/` menu on the empty line (top level or in a column) whose
 * content starts at `lineStart` (the caret is there), without typing a `/`.
 */
export function openSlashMenuOnLine(
  transaction: Transaction,
  lineStart: number
): Transaction {
  const meta: SlashMeta = { type: 'openOnLine', lineStart };
  return transaction.setMeta(slashMenuKey, meta);
}

/** The block editor's own block commands (Live has no page blocks). */
export const PAGE_COMMAND_IDS = {
  page: 'page'
} as const;

export type PageCommandId =
  (typeof PAGE_COMMAND_IDS)[keyof typeof PAGE_COMMAND_IDS];

/**
 * A command of the block editor's `/` menu: Live's, `/page`, and the column
 * layouts.
 */
export type BlockSlashCommandId =
  SlashCommandId | PageCommandId | ColumnCommandId;

/** The column commands, in menu order (after Live's commands). */
const COLUMN_COMMANDS: ReadonlyArray<ColumnCommandId> =
  Object.values(COLUMN_COMMAND_IDS);

/** The icon of every command (`Icon` names). */
export const SLASH_COMMAND_ICONS: Record<BlockSlashCommandId, IconName> = {
  heading1: 'heading1',
  heading2: 'heading2',
  heading3: 'heading3',
  bulletList: 'listBullet',
  orderedList: 'listOrdered',
  taskList: 'listTask',
  quote: 'quote',
  codeBlock: 'code',
  table: 'table',
  divider: 'minus',
  tableOfContents: 'transcript',
  image: 'image',
  wikilink: 'note',
  database: 'database',
  meeting: 'mic',
  page: 'note',
  callout: 'lightbulb',
  columns2: 'columns2',
  columns3: 'columns3',
  columns4: 'columns4',
  columns5: 'columns5'
};

function isColumnCommand(id: BlockSlashCommandId): id is ColumnCommandId {
  return (COLUMN_COMMANDS as ReadonlyArray<string>).includes(id);
}

function isPageCommand(id: BlockSlashCommandId): id is PageCommandId {
  return id === PAGE_COMMAND_IDS.page;
}

/** Live's commands, with `/page` right after `/database` when offered. */
function blockCommands(
  hasPage: boolean
): ReadonlyArray<SlashCommandId | PageCommandId> {
  if (!hasPage) {
    return SLASH_COMMANDS;
  }
  const at = SLASH_COMMANDS.indexOf(SLASH_COMMAND_IDS.database) + 1;
  return [
    ...SLASH_COMMANDS.slice(0, at),
    PAGE_COMMAND_IDS.page,
    ...SLASH_COMMANDS.slice(at)
  ];
}

export interface SlashMenuOption {
  id: BlockSlashCommandId;
  label: string;
  detail?: string;
  matched: number[];
}

/**
 * The commands offered for `query`, best first. With `columnLabels`, the
 * column layout commands come after Live's (not offered inside a column:
 * layouts never nest).
 */
export function slashMenuOptions(
  labels: Record<SlashCommandId, string>,
  query: string,
  isMac: boolean,
  columnLabels?: Record<ColumnCommandId, string>,
  /** The `/page` command's label; without it `/page` is not offered. */
  pageLabel?: string
): SlashMenuOption[] {
  const base = blockCommands(pageLabel !== undefined);
  const commands: ReadonlyArray<BlockSlashCommandId> = columnLabels
    ? [...base, ...COLUMN_COMMANDS]
    : base;
  const labelOf = (id: BlockSlashCommandId): string => {
    if (isColumnCommand(id)) {
      return columnLabels?.[id] ?? id;
    }
    return isPageCommand(id) ? (pageLabel ?? id) : labels[id];
  };
  return rankOptions(commands, query, id => ({
    label: labelOf(id),
    boost: -commands.indexOf(id)
  })).map(({ option, matched }) => ({
    id: option,
    label: labelOf(option),
    detail:
      isColumnCommand(option) || isPageCommand(option)
        ? undefined
        : slashDetail(option, isMac),
    matched
  }));
}

export function activeSlash(state: EditorState): ActiveSlash | null {
  return slashMenuKey.getState(state)?.active ?? null;
}

/** A transaction that typed into the note (not a load or external reload). */
function isTyping(transaction: Transaction, oldState: EditorState): boolean {
  return (
    transaction.docChanged &&
    !transaction.getMeta('preventUpdate') &&
    !transaction.getMeta(markdownSyncKey) &&
    transaction.doc.content.size > oldState.doc.content.size
  );
}

function applySlash(
  transaction: Transaction,
  previous: SlashState,
  oldState: EditorState,
  state: EditorState
): SlashState {
  const meta = transaction.getMeta(slashMenuKey) as SlashMeta | undefined;
  if (meta?.type === 'close') {
    return { active: null };
  }
  if (meta?.type === 'select') {
    return previous.active
      ? { active: { ...previous.active, selected: meta.index } }
      : previous;
  }
  if (meta?.type === 'openOnLine') {
    const opened = lineQueryAt(state, meta.lineStart);
    return { active: opened ? { ...opened, selected: 0 } : null };
  }
  const found = slashQueryAt(state);
  const prior = previous.active;
  if (!found) {
    // A line menu follows what is typed on its line.
    const line = prior?.isLineMenu
      ? lineQueryAt(state, transaction.mapping.map(prior.lineStart, -1))
      : null;
    return line && prior
      ? {
          active: {
            ...line,
            selected: prior.query === line.query ? prior.selected : 0
          }
        }
      : { active: null };
  }
  const isSameRun =
    prior !== null && transaction.mapping.map(prior.from) === found.from;
  if (meta?.type === 'open' || isTyping(transaction, oldState)) {
    return { active: { ...found, selected: 0 } };
  }
  // A deletion or a caret move keeps an open menu on the same `/`.
  return isSameRun
    ? {
        active: {
          ...found,
          selected: prior.query === found.query ? prior.selected : 0
        }
      }
    : { active: null };
}

/* ------------------------------------------------------------------ */
/* Applying a command                                                  */
/* ------------------------------------------------------------------ */

/** The Markdown Live inserts for a block command on an empty line. */
function insertedMarkdown(
  edit: (state: SourceState) => FormattingEdit
): string {
  const source = SourceState.create({ doc: '' });
  return edit(source)
    .changes.apply(source.doc)
    .toString()
    .replace(/^\n+|\n+$/g, '');
}

/**
 * Replaces the emptied paragraph at `position` with `nodes`; the caret
 * goes to the block after them (an empty paragraph, created if needed), as
 * Live puts it on the line after the inserted block.
 */
function replaceWithBlocks(
  transaction: Transaction,
  position: number,
  nodes: ProseMirrorNode[],
  caretAfter: boolean
): number {
  const paragraph = transaction.doc.nodeAt(position);
  const end = position + (paragraph?.nodeSize ?? 0);
  transaction.replaceWith(position, end, Fragment.fromArray(nodes));
  const after = position + nodes.reduce((sum, node) => sum + node.nodeSize, 0);
  if (caretAfter) {
    const next = transaction.doc.nodeAt(after);
    if (
      !next ||
      next.type.name !== BLOCK_NODES.paragraph ||
      next.content.size > 0
    ) {
      const empty = transaction.doc.type.schema.nodes[BLOCK_NODES.paragraph];
      if (empty) {
        transaction.insert(after, empty.create());
      }
    }
    transaction.setSelection(TextSelection.create(transaction.doc, after + 1));
  }
  return after;
}

/** Selects the whole text of the first text block inside the node at `position`. */
function selectFirstText(transaction: Transaction, position: number): void {
  const node = transaction.doc.nodeAt(position);
  const found: { range: { from: number; to: number } | null } = {
    range: null
  };
  node?.descendants((child, offset) => {
    if (found.range === null && child.isTextblock) {
      const start = position + 1 + offset + 1;
      found.range = { from: start, to: start + child.content.size };
    }
    return found.range === null;
  });
  const { range } = found;
  if (range) {
    transaction.setSelection(
      TextSelection.create(transaction.doc, range.from, range.to)
    );
  }
}

/**
 * Applies `/` command `id` for the query `slash`: one transaction (one undo
 * step) removes the `/query` and makes the block. `/image`, `/database` and
 * `/page` then hand over to the app (file picker, database or page creation).
 */
export function applySlashCommand(
  editor: Editor,
  slash: SlashQuery,
  id: BlockSlashCommandId,
  runtime: BlockEditorRuntime
): void {
  const labels = runtime.formattingLabels;
  const close: SlashMeta = { type: 'close' };
  const chain = editor.chain().command(({ tr }) => {
    // Its own undo step: one `⌘Z` brings the typed `/query` back.
    closeHistory(tr);
    tr.delete(slash.lineStart, slash.lineEnd).setMeta(slashMenuKey, close);
    return true;
  });
  const position = slash.lineStart - 1;
  const schema = editor.schema;
  const blockCommand = (
    edit: (state: SourceState) => FormattingEdit,
    after: 'caret-after' | 'select' | 'table'
  ) =>
    chain.command(({ tr }) => {
      const nodes = markdownToNodes(insertedMarkdown(edit), schema);
      replaceWithBlocks(tr, position, nodes, after === 'caret-after');
      if (after === 'select' || after === 'table') {
        // The callout's placeholder body, the table's first header cell:
        // typing replaces it.
        selectFirstText(tr, position);
      }
      return true;
    });
  if (isColumnCommand(id)) {
    chain
      .command(({ tr }) => {
        const { nodes } = schema;
        const columns = Array.from({ length: columnCountOf(id) }, () =>
          nodes[BLOCK_NODES.column].create(
            null,
            nodes[BLOCK_NODES.paragraph].create()
          )
        );
        replaceWithBlocks(
          tr,
          position,
          [nodes[BLOCK_NODES.columns].create(null, columns)],
          false
        );
        // The first column's empty line.
        tr.setSelection(TextSelection.create(tr.doc, position + 3));
        return true;
      })
      .run();
    return;
  }
  switch (id) {
    case SLASH_COMMAND_IDS.heading1:
    case SLASH_COMMAND_IDS.heading2:
    case SLASH_COMMAND_IDS.heading3: {
      const level = Number(id.slice(-1));
      chain.setNode(BLOCK_NODES.heading, { level }).run();
      return;
    }
    case SLASH_COMMAND_IDS.bulletList:
      chain.toggleBulletList().run();
      return;
    case SLASH_COMMAND_IDS.orderedList:
      chain.toggleOrderedList().run();
      return;
    case SLASH_COMMAND_IDS.taskList:
      chain.toggleTaskList().run();
      return;
    case SLASH_COMMAND_IDS.quote:
      chain.wrapIn(BLOCK_NODES.blockquote).run();
      return;
    case SLASH_COMMAND_IDS.codeBlock:
      chain.setNode(BLOCK_NODES.codeBlock).run();
      return;
    case SLASH_COMMAND_IDS.table:
      blockCommand(
        state => insertTable(state, labels.tableHeader),
        'table'
      ).run();
      return;
    case SLASH_COMMAND_IDS.divider:
      blockCommand(insertHorizontalRule, 'caret-after').run();
      return;
    case SLASH_COMMAND_IDS.tableOfContents:
      blockCommand(insertTableOfContents, 'caret-after').run();
      return;
    case SLASH_COMMAND_IDS.callout:
      blockCommand(
        state => insertCallout(state, labels.calloutPlaceholder),
        'select'
      ).run();
      return;
    case SLASH_COMMAND_IDS.wikilink:
      chain
        .command(({ tr }) => {
          tr.insertText('[[]]', slash.lineStart);
          tr.setSelection(TextSelection.create(tr.doc, slash.lineStart + 2));
          const open = { type: 'open' };
          tr.setMeta(wikilinkSuggestionKey, open);
          return true;
        })
        .run();
      return;
    case SLASH_COMMAND_IDS.image:
      chain.run();
      runtime.onRequestImage();
      return;
    case SLASH_COMMAND_IDS.database:
      chain.run();
      runtime.onRequestDatabase();
      return;
    case SLASH_COMMAND_IDS.meeting:
      chain.run();
      runtime.onRequestMeeting();
      return;
    case PAGE_COMMAND_IDS.page:
      chain.run();
      runtime.onRequestPage();
      return;
  }
}

/* ------------------------------------------------------------------ */
/* Plugin                                                              */
/* ------------------------------------------------------------------ */

function dispatchMeta(view: EditorView, meta: SlashMeta): void {
  view.dispatch(view.state.tr.setMeta(slashMenuKey, meta));
}

export const SlashMenu = Extension.create<{ runtime: BlockEditorRuntime }>({
  name: 'slashMenu',

  // Its keys (arrows, Enter, Escape) win over the list and formatting keys
  // while the menu is open.
  priority: 1100,

  addOptions() {
    return { runtime: HEADLESS_BLOCK_EDITOR_RUNTIME };
  },

  addProseMirrorPlugins() {
    const { editor } = this;
    const { runtime } = this.options;
    const isMac = isApplePlatform();
    const optionsFor = (state: EditorState) => {
      const active = activeSlash(state);
      if (!active) {
        return [];
      }
      const isNested = isInColumn(
        state.doc.resolve(Math.min(active.lineStart, state.doc.content.size))
      );
      return slashMenuOptions(
        runtime.formattingLabels.slashCommands,
        active.query,
        isMac,
        isNested ? undefined : runtime.columnLabels.commands,
        runtime.pageLinkLabels.command
      );
    };
    const pick = (view: EditorView, index: number): boolean => {
      const active = activeSlash(view.state);
      const option = optionsFor(view.state)[index];
      if (!active || !option) {
        return false;
      }
      applySlashCommand(editor, active, option.id, runtime);
      return true;
    };
    const handleKey = (view: EditorView, event: KeyboardEvent): boolean => {
      const { state } = view;
      if (
        event.key === ' ' &&
        event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        slashQueryAt(state)
      ) {
        dispatchMeta(view, { type: 'open' });
        return true;
      }
      const active = activeSlash(state);
      if (!active || event.metaKey || event.ctrlKey || event.altKey) {
        return false;
      }
      if (event.key === 'Escape') {
        dispatchMeta(view, { type: 'close' });
        return true;
      }
      const options = optionsFor(state);
      if (options.length === 0) {
        return false;
      }
      const last = options.length - 1;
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
        case 'Enter':
          return !event.isComposing && pick(view, active.selected);
        default:
          return false;
      }
    };
    return [
      new Plugin<SlashState>({
        key: slashMenuKey,
        state: {
          init: () => ({ active: null }),
          apply: applySlash
        },
        props: {
          handleKeyDown: handleKey,
          attributes: (state): Record<string, string> =>
            activeSlash(state) && optionsFor(state).length > 0
              ? { 'aria-expanded': 'true' }
              : {},
          handleDOMEvents: {
            blur: view => {
              if (activeSlash(view.state)) {
                dispatchMeta(view, { type: 'close' });
              }
              return false;
            }
          }
        },
        view: view => {
          const menu = new SuggestionMenu(view, index => pick(view, index));
          let shownKey: string | null = null;
          let shownItems: ReadonlyArray<SuggestionMenuItem> = [];
          const render = () => {
            const active = activeSlash(view.state);
            const options = optionsFor(view.state);
            if (!active || options.length === 0) {
              if (shownKey !== null) {
                shownKey = null;
                view.dom.removeAttribute('aria-activedescendant');
                view.dom.removeAttribute('aria-controls');
                menu.hide();
              }
              return;
            }
            const key = JSON.stringify(options);
            if (key !== shownKey) {
              shownKey = key;
              shownItems = options.map(option => ({
                label: option.label,
                detail: option.detail,
                matched: option.matched,
                icon: iconPath(SLASH_COMMAND_ICONS[option.id])
              }));
            }
            menu.show(
              shownItems,
              active.selected,
              active.isLineMenu ? active.lineStart : active.from + 1
            );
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
