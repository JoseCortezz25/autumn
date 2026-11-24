import { Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView, NodeView } from '@tiptap/pm/view';
import {
  collectTocHeadingsInTree,
  tocEntriesOf
} from '../../editor/live-preview-plan';
import type { TocEntry, TocHeading } from '../../editor/live-preview-plan';
import { createTableOfContentsCard } from '../../editor/toc-card';
import { noteMarkdownParser } from '../markdown/note-markdown-parser';
import { HEADLESS_BLOCK_EDITOR_RUNTIME } from './block-editor-runtime';
import type { BlockEditorRuntime } from './block-editor-runtime';
import { BLOCK_NODES } from './block-schema';
import { currentMarkdown, currentSerialization } from './markdown-sync';

/**
 * A `[TOC]` line as the Live editor shows it: a "Contents" card listing the
 * note's ATX headings as a numbered outline (read from the note's Markdown
 * with the same rules as Live), updated as headings change; a click (or
 * Enter/Space) on an entry puts the caret at the start of that heading and
 * scrolls it to the top. The line is kept as written (`marker`).
 */

/** The ATX headings of a note, as the table of contents lists them. */
export function tocHeadingsOfMarkdown(markdown: string): TocHeading[] {
  const tree = noteMarkdownParser.parse(markdown);
  return collectTocHeadingsInTree(tree, {
    slice: (from, to) => markdown.slice(from, to),
    lineStart: pos => (pos === 0 ? 0 : markdown.lastIndexOf('\n', pos - 1) + 1)
  });
}

interface TocState {
  headings: TocHeading[];
  entries: TocEntry[];
  /** `entries` as JSON: an unchanged outline keeps the same array. */
  key: string;
  decorations: DecorationSet;
}

const tocKey = new PluginKey<TocState>('tableOfContents');

/** Decoration spec key carrying the entries to the cards. */
const ENTRIES_SPEC = 'tocEntries';

function hasTableOfContents(doc: ProseMirrorNode): boolean {
  let found = false;
  doc.descendants(node => {
    if (found) {
      return false;
    }
    if (node.type.name === BLOCK_NODES.tableOfContents) {
      found = true;
    }
    return !node.isTextblock;
  });
  return found;
}

function tocStateFor(state: EditorState, previous: TocState | null): TocState {
  const markdown = hasTableOfContents(state.doc)
    ? currentMarkdown(state)
    : null;
  const headings =
    markdown === null
      ? (previous?.headings ?? [])
      : tocHeadingsOfMarkdown(markdown);
  const entries = tocEntriesOf(headings);
  const key = JSON.stringify(entries);
  const keptEntries =
    previous && previous.key === key ? previous.entries : entries;
  const decorations: Decoration[] = [];
  state.doc.descendants((node, position) => {
    if (node.type.name === BLOCK_NODES.tableOfContents) {
      decorations.push(
        Decoration.node(
          position,
          position + node.nodeSize,
          {},
          { [ENTRIES_SPEC]: keptEntries }
        )
      );
    }
    return !node.isTextblock;
  });
  return {
    headings,
    entries: keptEntries,
    key,
    decorations: DecorationSet.create(state.doc, decorations)
  };
}

function entriesOf(decorations: ReadonlyArray<Decoration>): TocEntry[] {
  for (const decoration of decorations) {
    const entries: unknown = decoration.spec[ENTRIES_SPEC];
    if (Array.isArray(entries)) {
      return entries as TocEntry[];
    }
  }
  return [];
}

/** Document position of heading `index` of the table of contents. */
export function tocHeadingPosition(
  state: EditorState,
  index: number
): number | null {
  const headings = tocKey.getState(state)?.headings ?? [];
  const heading = headings[index];
  const written = currentSerialization(state)?.written ?? [];
  const block = heading
    ? written.find(
        entry => heading.from >= entry.from && heading.from <= entry.to
      )
    : undefined;
  if (!heading || !block) {
    return null;
  }
  let offset = 0;
  for (let at = 0; at < block.position; at += 1) {
    offset += state.doc.child(at).nodeSize;
  }
  const top = state.doc.child(block.position);
  if (top.type.name === BLOCK_NODES.heading) {
    return offset + 1;
  }
  // A heading inside a list or quote: the same rank among its headings.
  const rank = headings
    .slice(0, index)
    .filter(other => other.from >= block.from && other.from <= block.to).length;
  const positions: number[] = [];
  top.descendants((node, position) => {
    if (node.type.name === BLOCK_NODES.heading) {
      positions.push(offset + 1 + position + 1);
    }
    return !node.isTextblock;
  });
  return positions[rank] ?? offset;
}

function jumpToHeading(view: EditorView, index: number): void {
  const position = tocHeadingPosition(view.state, index);
  if (position === null) {
    return;
  }
  const { state } = view;
  view.dispatch(
    state.tr.setSelection(TextSelection.near(state.doc.resolve(position)))
  );
  view.focus();
  const { node } = view.domAtPos(position);
  const element = node instanceof Element ? node : node.parentElement;
  element
    ?.closest('h1, h2, h3, h4, h5, h6')
    ?.scrollIntoView({ block: 'start' });
}

class TableOfContentsNodeView implements NodeView {
  dom: HTMLElement;

  private entries: TocEntry[];

  constructor(
    private readonly view: EditorView,
    decorations: ReadonlyArray<Decoration>,
    private readonly runtime: BlockEditorRuntime
  ) {
    this.entries = entriesOf(decorations);
    this.dom = document.createElement('div');
    this.dom.className = 'block-editor__toc';
    this.render();
  }

  private render(): void {
    this.dom.replaceChildren(
      createTableOfContentsCard(
        this.entries,
        this.runtime.tocTitle,
        this.runtime.tocEmptyLabel,
        index => jumpToHeading(this.view, index)
      )
    );
  }

  update(
    node: ProseMirrorNode,
    decorations: ReadonlyArray<Decoration>
  ): boolean {
    if (node.type.name !== BLOCK_NODES.tableOfContents) {
      return false;
    }
    const entries = entriesOf(decorations);
    if (entries !== this.entries) {
      this.entries = entries;
      this.render();
    }
    return true;
  }

  /** The entries are buttons: their clicks and keys are theirs. */
  stopEvent(event: Event): boolean {
    return (
      event.target instanceof Element && event.target.closest('button') !== null
    );
  }

  ignoreMutation(): boolean {
    return true;
  }
}

export interface TableOfContentsNodeOptions {
  runtime: BlockEditorRuntime;
}

export const TableOfContentsNode = Node.create<TableOfContentsNodeOptions>({
  name: BLOCK_NODES.tableOfContents,

  group: 'block',

  atom: true,

  selectable: true,

  draggable: false,

  addOptions() {
    return { runtime: HEADLESS_BLOCK_EDITOR_RUNTIME };
  },

  addAttributes() {
    return {
      /** The line as written (`[TOC]`, `[toc]`, `  [TOC]  `). */
      marker: { default: '[TOC]', rendered: false }
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-table-of-contents]',
        getAttrs: element => ({
          marker: element.getAttribute('data-table-of-contents') || '[TOC]'
        })
      }
    ];
  },

  renderHTML({ node }) {
    const marker: unknown = node.attrs.marker;
    return [
      'div',
      {
        'data-table-of-contents': typeof marker === 'string' ? marker : '[TOC]'
      }
    ];
  },

  addNodeView() {
    const { runtime } = this.options;
    return ({ view, decorations }) =>
      new TableOfContentsNodeView(view, decorations, runtime);
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<TocState>({
        key: tocKey,
        state: {
          init: (_config, state) => tocStateFor(state, null),
          apply: (transaction, value, _oldState, newState) =>
            transaction.docChanged ? tocStateFor(newState, value) : value
        },
        props: {
          decorations: state => tocKey.getState(state)?.decorations
        }
      })
    ];
  }
});
