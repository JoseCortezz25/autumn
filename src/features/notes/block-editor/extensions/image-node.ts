import { Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type {
  DecorationSource,
  EditorView,
  NodeView,
  ViewMutationRecord
} from '@tiptap/pm/view';
import {
  createImageElement,
  releaseImageElement
} from '../../editor/image-frame';
import { formatImageSize, parseImageAlt } from '../../editor/image-size';
import { HEADLESS_BLOCK_EDITOR_RUNTIME } from './block-editor-runtime';
import type { BlockEditorRuntime } from './block-editor-runtime';
import { BLOCK_NODES } from './block-schema';

/**
 * `![alt|N](src "title")` as an inline atom, laid out like the Live editor
 * lays out the Markdown around it: a line holding only this image is a
 * block image (with the viewer, Copy image, "⋯" size presets and drag
 * resize), the only content of a list item's first line sits full size
 * next to its marker, a line of 2+ images is a row sharing the width, and
 * an image inside running text is a small thumbnail. The attributes keep
 * the image exactly as written; a resize rewrites only the `|N` part of
 * the alt, as one undo step.
 */

export const IMAGE_LAYOUT_KINDS = {
  block: 'block',
  thumbnail: 'thumbnail',
  listItem: 'list-item',
  rowItem: 'row-item'
} as const;

export type ImageLayoutKind =
  (typeof IMAGE_LAYOUT_KINDS)[keyof typeof IMAGE_LAYOUT_KINDS];

export interface ImageLayout {
  kind: ImageLayoutKind;
  /** Images in the row (1 unless a row item). */
  rowCount: number;
  /** Position in the row (0 unless a row item). */
  rowIndex: number;
}

const THUMBNAIL: ImageLayout = {
  kind: IMAGE_LAYOUT_KINDS.thumbnail,
  rowCount: 1,
  rowIndex: 0
};

/** Decoration spec key carrying an image's layout to its node view. */
const LAYOUT_SPEC = 'imageLayout';

/** Whitespace between the images of a row (drawn with no width). */
const ROW_GAP_CLASS = 'block-editor__image-gap';

/** Paragraph holding an image line (block-sized images). */
const IMAGE_LINE_CLASS = 'block-editor__image-line';

/** Paragraph holding a row of images (one line of space around it). */
const IMAGE_ROW_LINE_CLASS = 'block-editor__image-line--row';

export interface ImageAttributes {
  /** The alt as written, `|N` size part included. */
  alt: string;
  src: string;
  /** The `"title"` text, or `null` when there is none. */
  title: string | null;
}

function attributesOf(node: ProseMirrorNode): ImageAttributes {
  const { alt, src, title } = node.attrs;
  return {
    alt: typeof alt === 'string' ? alt : '',
    src: typeof src === 'string' ? src : '',
    title: typeof title === 'string' ? title : null
  };
}

/** The Markdown of an image node. */
export function imageMarkdown(node: ProseMirrorNode): string {
  const { alt, src, title } = attributesOf(node);
  return `![${alt}](${src}${title === null ? '' : ` "${title}"`})`;
}

const MARKDOWN_IMAGE = /^!\[([^\]\n]*)\]\(([^\s)]+)(?: "([^"\n]*)")?\)$/;

/** The attributes of an image written as `markdown`, if it is one. */
function attributesOfMarkdown(markdown: string): ImageAttributes | null {
  const match = MARKDOWN_IMAGE.exec(markdown);
  return match
    ? { alt: match[1], src: match[2], title: match[3] ?? null }
    : null;
}

function isImage(node: ProseMirrorNode): boolean {
  return node.type.name === BLOCK_NODES.image;
}

function isBlankText(node: ProseMirrorNode): boolean {
  return (
    node.isText && (node.text ?? '').trim() === '' && node.marks.length === 0
  );
}

const QUOTE_NODES: ReadonlySet<string> = new Set([
  BLOCK_NODES.blockquote,
  BLOCK_NODES.callout
]);

const LIST_ITEM_NODES: ReadonlySet<string> = new Set([
  BLOCK_NODES.listItem,
  BLOCK_NODES.taskItem
]);

interface LineChild {
  node: ProseMirrorNode;
  position: number;
}

/**
 * Layout decorations, following the Live editor's rules for the Markdown:
 * a line (between line breaks) of a paragraph that holds only unmarked
 * images and blanks is an image line, except inside a quote or callout;
 * on the first line of a list item it sits next to the marker.
 */
function imageLayoutDecorations(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, position, parent) => {
    if (!node.isTextblock) {
      return !QUOTE_NODES.has(node.type.name);
    }
    if (node.type.name !== BLOCK_NODES.paragraph) {
      return false;
    }
    const isListStart =
      parent !== null &&
      LIST_ITEM_NODES.has(parent.type.name) &&
      parent.firstChild === node;
    let hasImageLine = false;
    let hasRow = false;
    let line: LineChild[] = [];
    let lineIndex = 0;
    const finishLine = () => {
      const images = line.filter(child => isImage(child.node));
      const isImageLine =
        images.length > 0 &&
        line.every(child =>
          isImage(child.node)
            ? child.node.marks.length === 0
            : isBlankText(child.node)
        );
      if (isImageLine) {
        hasImageLine = true;
        hasRow ||= images.length > 1;
        images.forEach((image, index) => {
          const layout: ImageLayout =
            images.length > 1
              ? {
                  kind: IMAGE_LAYOUT_KINDS.rowItem,
                  rowCount: images.length,
                  rowIndex: index
                }
              : {
                  kind:
                    isListStart && lineIndex === 0
                      ? IMAGE_LAYOUT_KINDS.listItem
                      : IMAGE_LAYOUT_KINDS.block,
                  rowCount: 1,
                  rowIndex: 0
                };
          decorations.push(
            Decoration.node(
              image.position,
              image.position + image.node.nodeSize,
              {},
              { [LAYOUT_SPEC]: layout }
            )
          );
        });
        for (const child of line) {
          if (!isImage(child.node)) {
            decorations.push(
              Decoration.inline(
                child.position,
                child.position + child.node.nodeSize,
                { class: ROW_GAP_CLASS }
              )
            );
          }
        }
      }
      line = [];
      lineIndex += 1;
    };
    node.forEach((child, offset) => {
      if (child.type.name === BLOCK_NODES.hardBreak) {
        finishLine();
        return;
      }
      line.push({ node: child, position: position + 1 + offset });
    });
    finishLine();
    if (hasImageLine) {
      decorations.push(
        Decoration.node(position, position + node.nodeSize, {
          class: hasRow
            ? `${IMAGE_LINE_CLASS} ${IMAGE_ROW_LINE_CLASS}`
            : IMAGE_LINE_CLASS
        })
      );
    }
    return false;
  });
  return DecorationSet.create(doc, decorations);
}

const imageLayoutKey = new PluginKey<DecorationSet>('imageLayout');

function layoutOf(decorations: ReadonlyArray<Decoration>): ImageLayout {
  for (const decoration of decorations) {
    const spec: unknown = decoration.spec[LAYOUT_SPEC];
    if (spec && typeof spec === 'object' && 'kind' in spec) {
      return spec as ImageLayout;
    }
  }
  return THUMBNAIL;
}

function sameLayout(left: ImageLayout, right: ImageLayout): boolean {
  return (
    left.kind === right.kind &&
    left.rowCount === right.rowCount &&
    left.rowIndex === right.rowIndex
  );
}

function wrapperClassName(layout: ImageLayout): string {
  switch (layout.kind) {
    case IMAGE_LAYOUT_KINDS.thumbnail:
      return 'cm-lp-image';
    case IMAGE_LAYOUT_KINDS.listItem:
      return 'cm-lp-image cm-lp-image--list';
    case IMAGE_LAYOUT_KINDS.rowItem:
      return `cm-lp-image cm-lp-image--row-item block-editor__image-row-item${
        layout.rowIndex === 0 ? ' block-editor__image-row-item--first' : ''
      }`;
    case IMAGE_LAYOUT_KINDS.block:
      return 'cm-lp-image cm-lp-image--block';
  }
}

/**
 * An image resized while its size toolbar was open: the re-created view
 * comes back selected, so the toolbar stays open between presets.
 */
let pendingSelection: { view: EditorView; src: string } | null = null;

/** The column an image may fill: a row share, else its paragraph. */
const COLUMN_SELECTOR = '.block-editor__image-row-item, p, li';

class ImageNodeView implements NodeView {
  dom: HTMLElement;

  private node: ProseMirrorNode;
  private layout: ImageLayout;

  constructor(
    node: ProseMirrorNode,
    private readonly view: EditorView,
    private readonly getPos: () => number | undefined,
    decorations: ReadonlyArray<Decoration>,
    private readonly runtime: BlockEditorRuntime
  ) {
    this.node = node;
    this.layout = layoutOf(decorations);
    const { src } = attributesOf(node);
    const isSelectedOnMount =
      pendingSelection?.view === view && pendingSelection.src === src;
    if (isSelectedOnMount) {
      pendingSelection = null;
    }
    this.dom = this.render(isSelectedOnMount);
  }

  private render(isSelectedOnMount: boolean): HTMLElement {
    const { alt: rawAlt, src } = attributesOf(this.node);
    const { text: alt, width } = parseImageAlt(rawAlt);
    const wrapper = createImageElement({
      src,
      alt,
      width,
      className: wrapperClassName(this.layout),
      isThumbnail: this.layout.kind === IMAGE_LAYOUT_KINDS.thumbnail,
      runtime: this.runtime,
      isSelectedOnMount,
      columnSelector: COLUMN_SELECTOR,
      commitWidth: (nextWidth, isSelected) =>
        this.commitWidth(nextWidth, isSelected)
    });
    wrapper.dataset.imageMarkdown = imageMarkdown(this.node);
    if (this.layout.kind === IMAGE_LAYOUT_KINDS.rowItem) {
      wrapper.style.setProperty(
        '--image-row-count',
        String(this.layout.rowCount)
      );
    }
    return wrapper;
  }

  /** Writes only the `|N` part of the alt, as its own undo step. */
  private commitWidth(width: number | null, isSelected: boolean): boolean {
    const position = this.getPos();
    if (position === undefined) {
      return false;
    }
    const node = this.view.state.doc.nodeAt(position);
    if (!node || !isImage(node)) {
      return false;
    }
    const attributes = attributesOf(node);
    const { sizeFrom } = parseImageAlt(attributes.alt);
    const alt = `${attributes.alt.slice(0, sizeFrom)}${formatImageSize(width)}`;
    if (alt === attributes.alt) {
      return false;
    }
    pendingSelection = isSelected
      ? { view: this.view, src: attributes.src }
      : null;
    try {
      const transaction = this.view.state.tr.setNodeMarkup(
        position,
        undefined,
        { ...node.attrs, alt }
      );
      this.view.dispatch(closeHistory(transaction));
    } finally {
      pendingSelection = null;
    }
    return true;
  }

  update(
    node: ProseMirrorNode,
    decorations: ReadonlyArray<Decoration>
  ): boolean {
    if (
      node.type !== this.node.type ||
      !sameAttributes(attributesOf(node), attributesOf(this.node)) ||
      !sameLayout(layoutOf(decorations), this.layout)
    ) {
      return false;
    }
    this.node = node;
    return true;
  }

  /** The image and its controls handle their own pointer and key events. */
  stopEvent(event: Event): boolean {
    return (
      event.target instanceof Element &&
      this.dom.contains(event.target) &&
      !event.type.startsWith('drag') &&
      event.type !== 'drop'
    );
  }

  ignoreMutation(_mutation: ViewMutationRecord): boolean {
    return true;
  }

  destroy(): void {
    releaseImageElement(this.dom);
  }
}

function sameAttributes(
  left: ImageAttributes,
  right: ImageAttributes
): boolean {
  return (
    left.alt === right.alt &&
    left.src === right.src &&
    left.title === right.title
  );
}

export interface ImageNodeOptions {
  runtime: BlockEditorRuntime;
}

export const ImageNode = Node.create<ImageNodeOptions>({
  name: BLOCK_NODES.image,

  group: 'inline',

  inline: true,

  atom: true,

  selectable: true,

  draggable: false,

  addOptions() {
    return { runtime: HEADLESS_BLOCK_EDITOR_RUNTIME };
  },

  addAttributes() {
    return {
      alt: { default: '', rendered: false },
      src: { default: '', rendered: false },
      title: { default: null, rendered: false }
    };
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-image-markdown]',
        getAttrs: element =>
          attributesOfMarkdown(
            element.getAttribute('data-image-markdown') ?? ''
          ) ?? false
      }
    ];
  },

  renderHTML({ node }) {
    return ['span', { 'data-image-markdown': imageMarkdown(node) }];
  },

  addNodeView() {
    const { runtime } = this.options;
    return ({ node, view, getPos, decorations }) =>
      new ImageNodeView(node, view, getPos, decorations, runtime);
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: imageLayoutKey,
        state: {
          init: (_config, state) => imageLayoutDecorations(state.doc),
          apply: (transaction, value, _oldState, newState) =>
            transaction.docChanged
              ? imageLayoutDecorations(newState.doc)
              : value
        },
        props: {
          decorations: (state): DecorationSource | undefined =>
            imageLayoutKey.getState(state)
        }
      })
    ];
  }
});
