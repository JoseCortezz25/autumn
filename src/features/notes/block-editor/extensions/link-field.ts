import { Extension } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import type { Mark, MarkType, Node as ProseMirrorNode } from '@tiptap/pm/model';
import {
  NodeSelection,
  Plugin,
  PluginKey,
  TextSelection
} from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { insertLink } from '../../editor/formatting-transforms';
import { tooltipSpaceOf } from '../../editor/tooltip-space';
import { wordRangeAt } from '../block-formatting';
import type { DocumentRange } from '../block-formatting';
import { runSourceTransform, sourceContextOf } from '../source-text-bridge';
import type { BlockEditorRuntime } from './block-editor-runtime';
import { HEADLESS_BLOCK_EDITOR_RUNTIME } from './block-editor-runtime';
import { BLOCK_MARKS, LINK_STYLES } from './block-schema';
import { createFixedOverlayProbe } from './fixed-overlay-offset';
import type { FixedOverlayProbe } from './fixed-overlay-offset';
import {
  isLinkChip,
  linkChipAttributesOf,
  linkChipAttributesOfMarkdown,
  selectedLinkChip
} from './link-chip-node';
import type { LinkChipAttributes } from './link-chip-node';

/**
 * `⌘K` (and the toolbar's Link button) with the Live editor's rules
 * (`insertLink`):
 * - a selection (or the word under the caret) becomes a link to the URL
 *   placeholder (`[text](url)`, the `linkUrlPlaceholder` copy) and the URL
 *   field opens with the placeholder selected, so typing replaces it, as
 *   Live selected `url` in the revealed source;
 * - inside a link, the field opens with its URL selected;
 * - a selected URL becomes a link to itself (Live wrote `[](URL)`, a link
 *   with no text, which a block editor cannot show);
 * - a caret outside words opens an empty field; the URL is inserted as a
 *   link to itself (Live inserted `[]()`).
 * Enter in the field sets the URL (empty: the link is removed), Escape
 * leaves the link as it is. In code and Markdown source, Live's transform
 * edits the characters.
 *
 * A selected link chip (a bare URL) opens the field with its raw URL: this
 * is how its URL is seen and edited from the keyboard. Enter sets the new
 * URL, written the way the chip was (bare or `<autolink>`) when the note's
 * parser reads it back as a chip, otherwise as `[url](url)`; an empty URL
 * removes the chip.
 */

interface LinkFieldState {
  /** The link being edited; an empty range inserts at `from`. */
  range: DocumentRange | null;
  /** The URL shown when the field opened. */
  href: string;
}

type LinkFieldMeta =
  { type: 'open'; range: DocumentRange; href: string } | { type: 'close' };

const CLOSED: LinkFieldState = { range: null, href: '' };

export const linkFieldKey = new PluginKey<LinkFieldState>('blockLinkField');

const URL_PATTERN = /^(?:[a-z][a-z0-9+.-]*:\/\/|mailto:|www\.)\S+$/i;

export const BLOCK_LINK_FIELD_HOST_CLASS = 'block-editor__link-host';

/** Gap (px) between the link and the field. */
const FIELD_GAP_PX = 4;

function linkType(state: EditorState): MarkType | null {
  return state.schema.marks[BLOCK_MARKS.link] ?? null;
}

/** The link run (same link mark) around `position`, if any. */
function linkRunAt(
  doc: ProseMirrorNode,
  position: number,
  type: MarkType
): { range: DocumentRange; mark: Mark } | null {
  const $position = doc.resolve(position);
  const block = $position.parent;
  if (!block.isTextblock) {
    return null;
  }
  const start = $position.start();
  let found: { range: DocumentRange; mark: Mark } | null = null;
  let current: { range: DocumentRange; mark: Mark } | null = null;
  block.forEach((child, offset) => {
    const mark = type.isInSet(child.marks);
    const from = start + offset;
    if (mark && current && current.mark.eq(mark) && current.range.to === from) {
      current.range.to = from + child.nodeSize;
    } else {
      current = mark
        ? { range: { from, to: from + child.nodeSize }, mark }
        : null;
    }
    if (
      current &&
      current.range.from <= position &&
      position <= current.range.to &&
      (position > current.range.from || position < current.range.to)
    ) {
      found = current;
    }
  });
  return found;
}

/** The link the selection is in (both ends inside the same link). */
function enclosingLink(
  state: EditorState
): { range: DocumentRange; mark: Mark } | null {
  const type = linkType(state);
  if (!type) {
    return null;
  }
  const { from, to, empty } = state.selection;
  const run = linkRunAt(state.doc, from, type);
  if (!run) {
    return null;
  }
  // A selected bare URL or `<autolink>` is URL text: it becomes a link to itself.
  const style: unknown = run.mark.attrs.markdownStyle;
  if (
    !empty &&
    (style === LINK_STYLES.bare || style === LINK_STYLES.autolink)
  ) {
    return null;
  }
  if (empty) {
    return run.range.from < from && from < run.range.to ? run : null;
  }
  return to <= run.range.to ? run : null;
}

export function linkFieldStateOf(state: EditorState): LinkFieldState {
  return linkFieldKey.getState(state) ?? CLOSED;
}

function openMeta(range: DocumentRange, href: string): LinkFieldMeta {
  return { type: 'open', range, href };
}

/**
 * `⌘K`: links the selection (or the word at the caret) and opens the URL
 * field. Always handled, so WebKit never runs its own command.
 */
export function startLinkEdit(editor: Editor, urlPlaceholder: string): boolean {
  const { state, view } = editor;
  if (sourceContextOf(state)) {
    runSourceTransform(
      state,
      transaction => view.dispatch(transaction),
      source => {
        const edit = insertLink(source, urlPlaceholder);
        return { changes: edit.changes, selection: edit.selection };
      }
    );
    return true;
  }
  const chip = selectedLinkChip(state);
  if (chip) {
    const range = {
      from: chip.position,
      to: chip.position + chip.node.nodeSize
    };
    view.dispatch(
      state.tr.setMeta(
        linkFieldKey,
        openMeta(range, linkChipAttributesOf(chip.node).href)
      )
    );
    return true;
  }
  const type = linkType(state);
  const { $from, from, to, empty } = state.selection;
  if (
    !type ||
    !$from.parent.isTextblock ||
    !$from.sameParent(state.selection.$to)
  ) {
    return true;
  }
  if (!$from.parent.type.allowsMarkType(type)) {
    return true;
  }
  const existing = enclosingLink(state);
  if (existing) {
    view.dispatch(
      state.tr.setMeta(
        linkFieldKey,
        openMeta(existing.range, String(existing.mark.attrs.href ?? ''))
      )
    );
    return true;
  }
  const target = empty ? wordRangeAt(state.doc, from) : { from, to };
  if (!target) {
    view.dispatch(
      state.tr.setMeta(linkFieldKey, openMeta({ from, to: from }, ''))
    );
    return true;
  }
  const text = state.doc.textBetween(target.from, target.to);
  const transaction = state.tr;
  if (URL_PATTERN.test(text.trim())) {
    transaction
      .removeMark(target.from, target.to, type)
      .addMark(
        target.from,
        target.to,
        type.create({ href: text.trim(), markdownStyle: LINK_STYLES.inline })
      );
    view.dispatch(transaction);
    return true;
  }
  transaction
    .addMark(
      target.from,
      target.to,
      type.create({ href: urlPlaceholder, markdownStyle: LINK_STYLES.inline })
    )
    .setMeta(linkFieldKey, openMeta(target, urlPlaceholder));
  view.dispatch(transaction);
  return true;
}

/**
 * Sets the URL typed in the field: the link gets `href` (empty: the link
 * is removed); with no link (a caret outside words), the URL is inserted as
 * a link to itself. The caret goes after the link; focus returns to the
 * text unless it went elsewhere (`shouldFocus` false).
 */
export function commitLinkEdit(
  view: EditorView,
  href: string,
  shouldFocus = true
): void {
  const { range } = linkFieldStateOf(view.state);
  const type = linkType(view.state);
  const meta: LinkFieldMeta = { type: 'close' };
  const transaction = view.state.tr.setMeta(linkFieldKey, meta);
  const url = href.trim();
  const chip = range ? linkChipIn(view.state.doc, range) : null;
  if (range && chip) {
    commitChipEdit(transaction, range, chip, url);
  } else if (range && type) {
    if (range.from === range.to) {
      if (url !== '') {
        transaction.insert(
          range.from,
          view.state.schema.text(url, [
            type.create({ href: url, markdownStyle: LINK_STYLES.inline })
          ])
        );
        transaction.setSelection(
          TextSelection.create(transaction.doc, range.from + url.length)
        );
      }
    } else if (url === '') {
      transaction.removeMark(range.from, range.to, type);
      transaction.setSelection(TextSelection.create(transaction.doc, range.to));
    } else {
      const current = linkRunAt(view.state.doc, range.from + 1, type);
      const isSameUrl = current?.mark.attrs.href === url;
      transaction.addMark(
        range.from,
        range.to,
        type.create({
          ...(current?.mark.attrs ?? {}),
          href: url,
          // A bare URL or `<autolink>` stays as written while its URL is unchanged.
          markdownStyle: isSameUrl
            ? current?.mark.attrs.markdownStyle
            : LINK_STYLES.inline
        })
      );
      transaction.setSelection(TextSelection.create(transaction.doc, range.to));
    }
  }
  view.dispatch(transaction.scrollIntoView());
  if (shouldFocus) {
    view.focus();
  }
}

/** The link chip `range` covers exactly, if any. */
function linkChipIn(
  doc: ProseMirrorNode,
  range: DocumentRange
): ProseMirrorNode | null {
  const node = doc.nodeAt(range.from);
  return node && isLinkChip(node) && range.to === range.from + node.nodeSize
    ? node
    : null;
}

/** The chip attributes `url` reads back as, keeping the chip's style first. */
function chipAttributesFor(
  url: string,
  current: LinkChipAttributes
): LinkChipAttributes | null {
  const autolink = linkChipAttributesOfMarkdown(`<${url}>`);
  const bare = linkChipAttributesOfMarkdown(url);
  const candidates =
    current.markdownStyle === LINK_STYLES.autolink
      ? [autolink, bare]
      : [bare, autolink];
  return candidates.find(candidate => candidate?.href === url) ?? null;
}

/**
 * Sets the URL of the chip at `range`: the same chip with the new URL when
 * it still reads back as a chip, `[url](url)` text otherwise, nothing when
 * `url` is empty. The caret goes after it.
 */
function commitChipEdit(
  transaction: Transaction,
  range: DocumentRange,
  chip: ProseMirrorNode,
  url: string
): void {
  if (url === '') {
    transaction.delete(range.from, range.to);
    transaction.setSelection(TextSelection.create(transaction.doc, range.from));
    return;
  }
  const current = linkChipAttributesOf(chip);
  const attributes = chipAttributesFor(url, current);
  let end = range.to;
  if (attributes) {
    if (
      attributes.href !== current.href ||
      attributes.markdownStyle !== current.markdownStyle
    ) {
      transaction.setNodeMarkup(range.from, undefined, attributes);
    }
  } else {
    const { schema } = transaction.doc.type;
    const link = schema.marks[BLOCK_MARKS.link];
    const marks = link
      ? [
          ...chip.marks,
          link.create({ href: url, markdownStyle: LINK_STYLES.inline })
        ]
      : chip.marks;
    transaction.replaceWith(range.from, range.to, schema.text(url, marks));
    end = range.from + url.length;
  }
  transaction.setSelection(TextSelection.create(transaction.doc, end));
}

/** Escape in the field: closes it, the link stays as it is. */
export function cancelLinkEdit(view: EditorView): void {
  const { range } = linkFieldStateOf(view.state);
  const meta: LinkFieldMeta = { type: 'close' };
  const transaction = view.state.tr.setMeta(linkFieldKey, meta);
  if (range && linkChipIn(view.state.doc, range)) {
    transaction.setSelection(NodeSelection.create(view.state.doc, range.from));
  } else if (range) {
    transaction.setSelection(
      TextSelection.create(view.state.doc, range.from, range.to)
    );
  }
  view.dispatch(transaction);
  view.focus();
}

function applyLinkField(
  transaction: Transaction,
  value: LinkFieldState
): LinkFieldState {
  const meta = transaction.getMeta(linkFieldKey) as LinkFieldMeta | undefined;
  if (meta?.type === 'open') {
    return { range: meta.range, href: meta.href };
  }
  if (meta?.type === 'close') {
    return CLOSED;
  }
  if (value.range && transaction.docChanged) {
    return {
      ...value,
      range: {
        from: transaction.mapping.map(value.range.from, 1),
        to: transaction.mapping.map(value.range.to, -1)
      }
    };
  }
  return value;
}

class LinkFieldView {
  private readonly host: HTMLElement;
  private readonly probe: FixedOverlayProbe;
  private shown: LinkFieldState = CLOSED;

  constructor(
    private readonly view: EditorView,
    private readonly runtime: BlockEditorRuntime
  ) {
    this.host = document.createElement('div');
    this.host.className = BLOCK_LINK_FIELD_HOST_CLASS;
    this.host.hidden = true;
    const parent = view.dom.parentElement ?? view.dom;
    parent.append(this.host);
    this.probe = createFixedOverlayProbe(parent);
  }

  update(): void {
    const value = linkFieldStateOf(this.view.state);
    if (value === this.shown) {
      return;
    }
    const wasOpen = this.shown.range !== null;
    this.shown = value;
    if (!value.range) {
      this.host.hidden = true;
      if (wasOpen) {
        this.runtime.onLinkFieldChange({ host: this.host, href: null });
      }
      return;
    }
    this.host.hidden = false;
    this.place(value.range);
    if (!wasOpen) {
      this.runtime.onLinkFieldChange({ host: this.host, href: value.href });
    }
  }

  /** Under the link's start, inside the pane. */
  private place(range: DocumentRange): void {
    try {
      const coords = this.view.coordsAtPos(range.from, 1);
      const space = tooltipSpaceOf(this.view.dom);
      const left = Math.max(
        space.left,
        Math.min(coords.left, space.right - this.host.offsetWidth)
      );
      const offset = this.probe.offset();
      const top = coords.bottom + FIELD_GAP_PX;
      this.host.style.top = `${Math.round(top - offset.top)}px`;
      this.host.style.left = `${Math.round(left - offset.left)}px`;
    } catch {
      // The link scrolled away: the field keeps its place.
    }
  }

  destroy(): void {
    if (this.shown.range) {
      this.runtime.onLinkFieldChange({ host: this.host, href: null });
    }
    this.probe.destroy();
    this.host.remove();
  }
}

/** The `⌘K` URL field; React renders the field into its host. */
export const LinkFieldExtension = Extension.create<{
  runtime: BlockEditorRuntime;
}>({
  name: 'blockLinkField',

  addOptions() {
    return { runtime: HEADLESS_BLOCK_EDITOR_RUNTIME };
  },

  addProseMirrorPlugins() {
    const { runtime } = this.options;
    return [
      new Plugin<LinkFieldState>({
        key: linkFieldKey,
        state: {
          init: () => CLOSED,
          apply: applyLinkField
        },
        view: view => {
          const fieldView = new LinkFieldView(view, runtime);
          return {
            update: () => fieldView.update(),
            destroy: () => fieldView.destroy()
          };
        }
      })
    ];
  }
});
