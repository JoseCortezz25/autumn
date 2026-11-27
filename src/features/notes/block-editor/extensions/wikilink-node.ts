import { InputRule, Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { EMPTY_LINK_TITLE_INDEX } from '../../model/link-resolution';
import type { LinkTitleIndex } from '../../model/link-resolution';
import { extractLinks } from '../../model/wikilink';
import type { WikiLink } from '../../model/wikilink';
import { HEADLESS_BLOCK_EDITOR_RUNTIME } from './block-editor-runtime';
import type { BlockEditorRuntime } from './block-editor-runtime';
import { BLOCK_NODES } from './block-schema';

/**
 * `[[target]]` / `[[target|alias]]` as an inline chip, like the Live
 * editor's: labelled with the alias (or the target), styled and titled by
 * whether the target resolves (resolved, ambiguous, unresolved), opened with
 * a click (or `⌘`+click). The attributes keep the link exactly as written
 * (spaces around the target or alias included), so it is written back byte
 * for byte; the grammar is the app's (`model/wikilink.ts`).
 */

export interface WikilinkAttributes {
  /** The target segment as written (may have surrounding spaces). */
  target: string;
  /** The alias segment as written, or `null` when there is no `|`. */
  alias: string | null;
}

function attributesOf(node: ProseMirrorNode): WikilinkAttributes {
  const { target, alias } = node.attrs;
  return {
    target: typeof target === 'string' ? target : '',
    alias: typeof alias === 'string' ? alias : null
  };
}

/** The Markdown of a wiki-link node. */
export function wikilinkMarkdown(node: ProseMirrorNode): string {
  const { target, alias } = attributesOf(node);
  return `[[${target}${alias === null ? '' : `|${alias}`}]]`;
}

/** The link a wiki-link node holds (trimmed target and alias), if valid. */
export function wikilinkOf(node: ProseMirrorNode): WikiLink | null {
  const markdown = wikilinkMarkdown(node);
  const [link] = extractLinks(markdown);
  return link && link.from === 0 && link.to === markdown.length ? link : null;
}

/** What the chip shows: the alias when present, otherwise the target. */
function labelOf(node: ProseMirrorNode): string {
  const link = wikilinkOf(node);
  return link ? (link.alias ?? link.target) : wikilinkMarkdown(node);
}

const CHIP_CLASS = 'cm-wikilink-chip';
const WIKILINK_SELECTOR = 'span[data-wikilink]';

interface WikilinkIndexState {
  index: LinkTitleIndex;
  decorations: DecorationSet;
}

interface WikilinkIndexMeta {
  index: LinkTitleIndex;
}

export const wikilinkIndexKey = new PluginKey<WikilinkIndexState>(
  'wikilinkIndex'
);

/** Replaces the note titles used to style links (and to autocomplete `[[`). */
export function setWikilinkIndex(
  transaction: Transaction,
  index: LinkTitleIndex
): Transaction {
  const meta: WikilinkIndexMeta = { index };
  return transaction
    .setMeta(wikilinkIndexKey, meta)
    .setMeta('addToHistory', false);
}

/** The note titles the editor styles links with. */
export function currentLinkIndex(state: EditorState): LinkTitleIndex {
  return wikilinkIndexKey.getState(state)?.index ?? EMPTY_LINK_TITLE_INDEX;
}

/** Resolution class and tooltip of every chip (they follow title changes). */
function chipDecorations(
  doc: ProseMirrorNode,
  index: LinkTitleIndex,
  runtime: BlockEditorRuntime
): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, position) => {
    if (node.type.name !== BLOCK_NODES.wikilink) {
      // Code holds no links.
      return !node.type.spec.code;
    }
    const link = wikilinkOf(node);
    if (link) {
      const resolution = index.resolve(link.target);
      decorations.push(
        Decoration.node(position, position + node.nodeSize, {
          class: `${CHIP_CLASS}--${resolution.state}`,
          title: runtime.wikilinkTitle(link.target, resolution)
        })
      );
    }
    return false;
  });
  return DecorationSet.create(doc, decorations);
}

function chipAt(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element
    ? target.closest<HTMLElement>(WIKILINK_SELECTOR)
    : null;
}

/** `[[target]]` / `[[target|alias]]` typed with its closing `]]`. */
const TYPED_LINK_PATTERN = /(?<!\\)\[\[([^[\]\n]+)\]\]$/;

export interface WikilinkNodeOptions {
  runtime: BlockEditorRuntime;
  /** Note titles the editor starts with. */
  linkIndex: LinkTitleIndex;
}

export const WikilinkNode = Node.create<WikilinkNodeOptions>({
  name: BLOCK_NODES.wikilink,

  group: 'inline',

  inline: true,

  atom: true,

  selectable: true,

  draggable: false,

  addOptions() {
    return {
      runtime: HEADLESS_BLOCK_EDITOR_RUNTIME,
      linkIndex: EMPTY_LINK_TITLE_INDEX
    };
  },

  addAttributes() {
    return {
      target: { default: '', rendered: false },
      alias: { default: null, rendered: false }
    };
  },

  parseHTML() {
    return [
      {
        tag: WIKILINK_SELECTOR,
        getAttrs: element => {
          const match = /^\[\[([^|\]]*)(?:\|([^\]]*))?\]\]$/.exec(
            element.getAttribute('data-markdown') ?? ''
          );
          return match ? { target: match[1], alias: match[2] ?? null } : false;
        }
      }
    ];
  },

  renderHTML({ node }) {
    const link = wikilinkOf(node);
    return [
      'span',
      {
        class: CHIP_CLASS,
        role: 'link',
        'data-wikilink': '',
        'data-target': link?.target ?? '',
        'data-markdown': wikilinkMarkdown(node)
      },
      labelOf(node)
    ];
  },

  addInputRules() {
    const { type } = this;
    return [
      new InputRule({
        find: TYPED_LINK_PATTERN,
        handler: ({ state, range, match }) => {
          const [link] = extractLinks(match[0]);
          if (!link || link.from !== 0 || link.to !== match[0].length) {
            return null;
          }
          const inner = match[1];
          const pipe = inner.indexOf('|');
          state.tr.replaceWith(
            range.from,
            range.to,
            type.create({
              target: pipe === -1 ? inner : inner.slice(0, pipe),
              alias: pipe === -1 ? null : inner.slice(pipe + 1)
            })
          );
          return undefined;
        }
      })
    ];
  },

  addProseMirrorPlugins() {
    const { runtime, linkIndex } = this.options;
    return [
      new Plugin<WikilinkIndexState>({
        key: wikilinkIndexKey,
        state: {
          init: (_config, state) => ({
            index: linkIndex,
            decorations: chipDecorations(state.doc, linkIndex, runtime)
          }),
          apply: (transaction, value, _oldState, newState) => {
            const meta = transaction.getMeta(wikilinkIndexKey) as
              WikilinkIndexMeta | undefined;
            if (meta) {
              return {
                index: meta.index,
                decorations: chipDecorations(newState.doc, meta.index, runtime)
              };
            }
            return transaction.docChanged
              ? {
                  index: value.index,
                  decorations: chipDecorations(
                    newState.doc,
                    value.index,
                    runtime
                  )
                }
              : value;
          }
        },
        props: {
          decorations: state => wikilinkIndexKey.getState(state)?.decorations,
          handleDOMEvents: {
            // Keep the caret where it is; the click itself navigates.
            mousedown: (_view, event) => {
              if (event.button !== 0 || !chipAt(event.target)) {
                return false;
              }
              event.preventDefault();
              return true;
            },
            click: (_view, event) => {
              const chip = chipAt(event.target);
              if (!chip) {
                return false;
              }
              event.preventDefault();
              const target = chip.getAttribute('data-target');
              if (target) {
                runtime.onOpenWikilink(target);
              }
              return true;
            }
          }
        }
      })
    ];
  }
});
