import { Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { NodeView } from '@tiptap/pm/view';
import { iconPath } from '@/shared/ui/atoms/icon';
import type { LinkTitleIndex } from '../../model/link-resolution';
import { parsePageMarkerLine } from '../../model/page-marker';
import { HEADLESS_BLOCK_EDITOR_RUNTIME } from './block-editor-runtime';
import type { BlockEditorRuntime } from './block-editor-runtime';
import { BLOCK_NODES } from './block-schema';
import { currentLinkIndex } from './wikilink-node';

/**
 * A `<!-- page: <note-id> -->` line (contract §13) as the block editor shows
 * it: a child page, with the page icon and the child's live title (from the
 * note titles, so a rename never breaks it); a click opens the page. An id
 * that names no note shows a muted "Page not found". The line is kept as
 * written (`markdown`).
 *
 * Removing a page block by editing (Backspace, Delete, cut, typing over a
 * selection, a block menu action) never happens on its own: the transaction
 * is held back and handed to the app (`onPageBlocksRemoved`), which asks the
 * user to confirm deleting the page and then applies it
 * (`confirmPageRemoval`). External reloads (`preventUpdate`) pass.
 */

export interface PageLinkLabels {
  /** The `/page` command. */
  command: string;
  /** The title shown for a page whose title is not known yet. */
  untitled: string;
  /** Shown for an id that names no note. */
  notFound: string;
  /** Accessible name of the block (it opens the page). */
  open: (title: string) => string;
}

/** Page blocks removed by an edit that waits for the user's confirmation. */
export interface PageRemoval {
  /** The removed pages, in document order (each once). */
  noteIds: string[];
  /** The held-back edit; apply it with `confirmPageRemoval`. */
  transaction: Transaction;
}

/** What the editor hands the app when page blocks were removed by an edit. */
export interface PageRemovalRequest {
  /** The pages whose blocks the edit removes. */
  noteIds: string[];
  /**
   * Applies the held-back edit. `false` (nothing applied) when the note
   * changed since: the blocks stay and nothing must be deleted.
   */
  apply: () => boolean;
}

/** The line a page node was written as. */
export function pageLinkMarkdownOf(node: ProseMirrorNode): string {
  const markdown: unknown = node.attrs.markdown;
  return typeof markdown === 'string' ? markdown : '';
}

/** The note a page node shows, or `null` for a malformed line. */
export function pageLinkIdOf(node: ProseMirrorNode): string | null {
  return parsePageMarkerLine(pageLinkMarkdownOf(node));
}

const confirmedRemovalKey = new PluginKey('pageRemovalConfirmed');

/**
 * Marks a held-back edit as confirmed so it applies. It stays out of the
 * undo history: undoing it would bring back a block for a deleted page.
 */
export function confirmPageRemoval(transaction: Transaction): Transaction {
  return transaction
    .setMeta(confirmedRemovalKey, true)
    .setMeta('addToHistory', false);
}

function pageCounts(doc: ProseMirrorNode): Map<string, number> {
  const counts = new Map<string, number>();
  doc.descendants(node => {
    if (node.type.name === BLOCK_NODES.pageLink) {
      const id = pageLinkIdOf(node);
      if (id !== null) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
      return false;
    }
    return !node.isTextblock;
  });
  return counts;
}

/**
 * Whether the titles are still loading. Checked by content, not identity:
 * Tiptap copies an extension's options, so the editor's starting index is
 * never the `EMPTY_LINK_TITLE_INDEX` object itself.
 */
function isLoading(index: LinkTitleIndex): boolean {
  return index.noteCount === 0;
}

/**
 * Pages whose last block `transaction` removes. A page the note titles do
 * not know (deleted elsewhere) is not guarded once the titles are loaded.
 */
export function removedPageIds(
  before: ProseMirrorNode,
  after: ProseMirrorNode,
  index: LinkTitleIndex
): string[] {
  const kept = pageCounts(after);
  const removed: string[] = [];
  for (const id of pageCounts(before).keys()) {
    const isKnown = isLoading(index) || index.titleOf(id) !== null;
    if (!kept.has(id) && isKnown) {
      removed.push(id);
    }
  }
  return removed;
}

/** What a page block shows. */
type PageLinkView =
  { kind: 'page'; noteId: string; title: string } | { kind: 'missing' };

const VIEW_SPEC = 'pageLinkView';

function viewOf(
  node: ProseMirrorNode,
  index: LinkTitleIndex,
  labels: PageLinkLabels
): PageLinkView {
  const noteId = pageLinkIdOf(node);
  if (noteId === null) {
    return { kind: 'missing' };
  }
  if (isLoading(index)) {
    // Titles still loading: the page is assumed to exist.
    return { kind: 'page', noteId, title: labels.untitled };
  }
  const title = index.titleOf(noteId);
  if (title === null) {
    return { kind: 'missing' };
  }
  return {
    kind: 'page',
    noteId,
    title: title.trim() === '' ? labels.untitled : title
  };
}

function viewDecorations(
  doc: ProseMirrorNode,
  index: LinkTitleIndex,
  labels: PageLinkLabels
): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, position) => {
    if (node.type.name === BLOCK_NODES.pageLink) {
      decorations.push(
        Decoration.node(
          position,
          position + node.nodeSize,
          {},
          { [VIEW_SPEC]: viewOf(node, index, labels) }
        )
      );
      return false;
    }
    return !node.isTextblock;
  });
  return DecorationSet.create(doc, decorations);
}

function viewFrom(decorations: ReadonlyArray<Decoration>): PageLinkView {
  for (const decoration of decorations) {
    const view: unknown = decoration.spec[VIEW_SPEC];
    if (typeof view === 'object' && view !== null) {
      return view as PageLinkView;
    }
  }
  return { kind: 'missing' };
}

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

function pageIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NAMESPACE, 'svg');
  svg.setAttribute('class', 'block-editor__page-icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const shape = document.createElementNS(SVG_NAMESPACE, 'path');
  shape.setAttribute('d', iconPath('note'));
  svg.append(shape);
  return svg;
}

class PageLinkNodeView implements NodeView {
  dom: HTMLElement;

  private shown: PageLinkView;

  constructor(
    decorations: ReadonlyArray<Decoration>,
    private readonly runtime: BlockEditorRuntime
  ) {
    this.dom = document.createElement('div');
    this.dom.className = 'block-editor__page';
    this.dom.contentEditable = 'false';
    this.shown = viewFrom(decorations);
    this.render();
  }

  private render(): void {
    const { shown } = this;
    const labels = this.runtime.pageLinkLabels;
    if (shown.kind === 'missing') {
      const missing = document.createElement('div');
      missing.className =
        'block-editor__page-link block-editor__page-link--missing';
      const text = document.createElement('span');
      text.className = 'block-editor__page-title';
      text.textContent = labels.notFound;
      missing.append(pageIcon(), text);
      this.dom.replaceChildren(missing);
      return;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'block-editor__page-link';
    button.setAttribute('aria-label', labels.open(shown.title));
    const text = document.createElement('span');
    text.className = 'block-editor__page-title';
    // Text only: a title is never interpreted as markup.
    text.textContent = shown.title;
    button.append(pageIcon(), text);
    const { noteId } = shown;
    button.addEventListener('mousedown', event => {
      if (event.button === 0) {
        event.preventDefault();
      }
    });
    button.addEventListener('click', event => {
      event.preventDefault();
      this.runtime.onOpenPage(noteId);
    });
    this.dom.replaceChildren(button);
  }

  update(
    node: ProseMirrorNode,
    decorations: ReadonlyArray<Decoration>
  ): boolean {
    if (node.type.name !== BLOCK_NODES.pageLink) {
      return false;
    }
    const next = viewFrom(decorations);
    if (JSON.stringify(next) !== JSON.stringify(this.shown)) {
      this.shown = next;
      this.render();
    }
    return true;
  }

  /** The button's clicks and keys are its own. */
  stopEvent(event: Event): boolean {
    return (
      event.target instanceof Element && event.target.closest('button') !== null
    );
  }

  ignoreMutation(): boolean {
    return true;
  }
}

export interface PageLinkNodeOptions {
  runtime: BlockEditorRuntime;
}

/** Last decorations built, reused while the document and titles stay the same. */
interface ViewCache {
  doc: ProseMirrorNode;
  index: LinkTitleIndex;
  decorations: DecorationSet;
}

function isExternal(transaction: Transaction): boolean {
  return transaction.getMeta('preventUpdate') === true;
}

export const PageLinkNode = Node.create<PageLinkNodeOptions>({
  name: BLOCK_NODES.pageLink,

  group: 'block',

  atom: true,

  selectable: true,

  draggable: false,

  addOptions() {
    return { runtime: HEADLESS_BLOCK_EDITOR_RUNTIME };
  },

  addAttributes() {
    return {
      /** The marker line as written. */
      markdown: { default: '', rendered: false }
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-page-marker]',
        getAttrs: element => {
          const markdown = element.getAttribute('data-page-marker') ?? '';
          return parsePageMarkerLine(markdown) ? { markdown } : false;
        }
      }
    ];
  },

  renderHTML({ node }) {
    return ['div', { 'data-page-marker': pageLinkMarkdownOf(node) }];
  },

  addNodeView() {
    const { runtime } = this.options;
    return ({ decorations }) => new PageLinkNodeView(decorations, runtime);
  },

  addProseMirrorPlugins() {
    const { runtime } = this.options;
    let cache: ViewCache | null = null;
    const decorationsFor = (state: EditorState): DecorationSet => {
      const index = currentLinkIndex(state);
      if (cache?.doc !== state.doc || cache.index !== index) {
        cache = {
          doc: state.doc,
          index,
          decorations: viewDecorations(state.doc, index, runtime.pageLinkLabels)
        };
      }
      return cache.decorations;
    };
    return [
      new Plugin({
        key: new PluginKey('pageLink'),
        props: {
          decorations: decorationsFor
        },
        filterTransaction: (transaction, state) => {
          if (
            !transaction.docChanged ||
            isExternal(transaction) ||
            transaction.getMeta(confirmedRemovalKey) === true
          ) {
            return true;
          }
          const noteIds = removedPageIds(
            state.doc,
            transaction.doc,
            currentLinkIndex(state)
          );
          if (noteIds.length === 0) {
            return true;
          }
          runtime.onPageBlocksRemoved({ noteIds, transaction });
          return false;
        }
      })
    ];
  }
});
