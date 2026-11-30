import { Extension, Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import type { NodeView, ViewMutationRecord } from '@tiptap/pm/view';
import { chipTargetOf, deriveLinkName } from '../../model/link-chip';
import { LINK_PREVIEW_STATUSES } from '../../model/link-preview-cache';
import { parseTableCellContent } from '../markdown/block-markdown-parser';
import type { BlockEditorRuntime } from './block-editor-runtime';
import { HEADLESS_BLOCK_EDITOR_RUNTIME } from './block-editor-runtime';
import { BLOCK_NODES, LINK_STYLES } from './block-schema';

/**
 * A bare URL (`https://…`, `www.…`) or `<https://…>` autolink as an inline
 * chip, like Notion's link mention: the site's favicon and the page title
 * (fetched once by Rust, `runtime.linkPreviews`), or a generic link icon
 * and a name derived from the URL until then, offline, on failure or for a
 * page behind a sign-in. The tooltip is the full URL. The Markdown stays
 * exactly as written: the node keeps the URL and how it was written
 * (`markdownStyle`), and writes it back byte for byte. `[text](url)` links
 * stay text with a link mark.
 *
 * - A click places the caret or selects the chip; it never navigates.
 * - A double click, `⌘`/Ctrl+click, or Enter on the selected chip opens the
 *   URL in the system browser (`runtime.onOpenLink`).
 * - `⌘K` on the selected chip opens the link field with the raw URL to see
 *   or edit it (`link-field.ts`); the arrow keys select the chip from
 *   either side, as for every inline atom.
 * - Find in note matches the URL (`find-in-blocks.ts`); copying writes the
 *   URL (the clipboard holds the Markdown).
 */

export type LinkChipStyle =
  typeof LINK_STYLES.bare | typeof LINK_STYLES.autolink;

export interface LinkChipAttributes {
  /** The URL as written (no `<` `>`). */
  href: string;
  markdownStyle: LinkChipStyle;
}

export const LINK_CHIP_CLASS = 'block-editor__link-chip';
const CHIP_SELECTOR = 'span[data-link-chip], a[data-link-chip]';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
/** The `link` icon of the Icon atom. */
const LINK_ICON_PATH =
  'M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1.2 1.2M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1.2-1.2';

/** Favicon and generic icon size (px): fixed, so a preview never moves text. */
const ICON_SIZE = '16';

export function isLinkChip(node: ProseMirrorNode | null | undefined): boolean {
  return node?.type.name === BLOCK_NODES.linkChip;
}

export function linkChipAttributesOf(
  node: ProseMirrorNode
): LinkChipAttributes {
  const { href, markdownStyle } = node.attrs;
  return {
    href: typeof href === 'string' ? href : '',
    markdownStyle:
      markdownStyle === LINK_STYLES.autolink
        ? LINK_STYLES.autolink
        : LINK_STYLES.bare
  };
}

/** The Markdown of a link chip: the URL, or `<URL>` for an autolink. */
export function linkChipMarkdown(node: ProseMirrorNode): string {
  const { href, markdownStyle } = linkChipAttributesOf(node);
  return markdownStyle === LINK_STYLES.autolink ? `<${href}>` : href;
}

/**
 * The chip attributes `markdown` reads as, when the note's parser reads it
 * as exactly one link chip (so the chip writes back as the same chip).
 */
export function linkChipAttributesOfMarkdown(
  markdown: string
): LinkChipAttributes | null {
  if (markdown === '' || /[\r\n]/.test(markdown)) {
    return null;
  }
  const content = parseTableCellContent(markdown);
  const [only] = content;
  if (
    content.length !== 1 ||
    only.type !== BLOCK_NODES.linkChip ||
    (only.marks?.length ?? 0) > 0
  ) {
    return null;
  }
  const href: unknown = only.attrs?.href;
  const style: unknown = only.attrs?.markdownStyle;
  return typeof href === 'string'
    ? {
        href,
        markdownStyle:
          style === LINK_STYLES.autolink
            ? LINK_STYLES.autolink
            : LINK_STYLES.bare
      }
    : null;
}

/**
 * The selected chip and its position, if any: a node selection of a chip
 * (a click, the arrow keys) or a selection covering exactly one chip
 * (`⇧`+arrow).
 */
export function selectedLinkChip(
  state: EditorState
): { node: ProseMirrorNode; position: number } | null {
  const { selection } = state;
  if (selection instanceof NodeSelection) {
    return isLinkChip(selection.node)
      ? { node: selection.node, position: selection.from }
      : null;
  }
  const node = state.doc.nodeAt(selection.from);
  return node && isLinkChip(node) && selection.to === selection.from + 1
    ? { node, position: selection.from }
    : null;
}

/** Enter on a selected chip: opens its URL. */
export function openSelectedLinkChip(
  state: EditorState,
  runtime: BlockEditorRuntime
): boolean {
  const chip = selectedLinkChip(state);
  const target = chip
    ? chipTargetOf(linkChipAttributesOf(chip.node).href)
    : null;
  if (target === null) {
    return false;
  }
  runtime.onOpenLink(target);
  return true;
}

function linkIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NAMESPACE, 'svg');
  svg.setAttribute('class', `${LINK_CHIP_CLASS}-generic`);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', ICON_SIZE);
  svg.setAttribute('height', ICON_SIZE);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const shape = document.createElementNS(SVG_NAMESPACE, 'path');
  shape.setAttribute('d', LINK_ICON_PATH);
  svg.append(shape);
  return svg;
}

/** The chip views by their element, for the open handlers. */
const chipViews = new WeakMap<Element, LinkChipView>();

function chipAt(target: EventTarget | null): LinkChipView | null {
  const element =
    target instanceof Element ? target.closest(CHIP_SELECTOR) : null;
  return element ? (chipViews.get(element) ?? null) : null;
}

/**
 * The chip's DOM: icon and label, updated in place when the preview
 * arrives (the icon box has a fixed size, only the label text changes).
 */
class LinkChipView implements NodeView {
  readonly dom: HTMLElement;
  /** The absolute URL the chip opens and previews (`null`: none). */
  target: string | null = null;

  private node: ProseMirrorNode;
  private readonly icon: HTMLElement;
  private readonly label: HTMLElement;
  /** The favicon shown (`null`: the generic icon). */
  private faviconUrl: string | null | undefined = undefined;
  private unsubscribe: () => void = () => undefined;

  constructor(
    node: ProseMirrorNode,
    private readonly runtime: BlockEditorRuntime
  ) {
    this.node = node;
    this.dom = document.createElement('span');
    this.dom.className = LINK_CHIP_CLASS;
    this.dom.setAttribute('data-link-chip', '');
    this.dom.setAttribute('role', 'link');
    this.icon = document.createElement('span');
    this.icon.className = `${LINK_CHIP_CLASS}-icon`;
    this.icon.setAttribute('aria-hidden', 'true');
    this.label = document.createElement('span');
    this.label.className = `${LINK_CHIP_CLASS}-label`;
    this.dom.append(this.icon, this.label);
    chipViews.set(this.dom, this);
    this.show(node, true);
  }

  private show(node: ProseMirrorNode, isFirst: boolean): void {
    this.node = node;
    const { href } = linkChipAttributesOf(node);
    const target = chipTargetOf(href);
    this.dom.title = target ?? href;
    this.dom.setAttribute('data-markdown', linkChipMarkdown(node));
    if (isFirst || target !== this.target) {
      this.unsubscribe();
      this.unsubscribe = () => undefined;
      this.target = target;
      if (target !== null) {
        const { linkPreviews } = this.runtime;
        this.unsubscribe = linkPreviews.subscribe(target, () => this.render());
        linkPreviews.request(target);
      }
    }
    this.render();
  }

  private render(): void {
    const { href } = linkChipAttributesOf(this.node);
    const state =
      this.target === null
        ? null
        : this.runtime.linkPreviews.stateOf(this.target);
    const preview =
      state?.status === LINK_PREVIEW_STATUSES.ready ? state.preview : null;
    const label =
      preview?.title ??
      this.runtime.linkChipName(deriveLinkName(this.target ?? href));
    if (this.label.textContent !== label) {
      this.label.textContent = label;
    }
    this.dom.classList.toggle(
      `${LINK_CHIP_CLASS}--titled`,
      Boolean(preview?.title)
    );
    this.showIcon(preview?.faviconUrl ?? null);
  }

  private showIcon(faviconUrl: string | null): void {
    if (faviconUrl === this.faviconUrl) {
      return;
    }
    this.faviconUrl = faviconUrl;
    if (faviconUrl === null) {
      this.icon.replaceChildren(linkIcon());
      return;
    }
    const image = document.createElement('img');
    image.className = `${LINK_CHIP_CLASS}-favicon`;
    image.alt = '';
    image.width = Number(ICON_SIZE);
    image.height = Number(ICON_SIZE);
    image.draggable = false;
    image.decoding = 'async';
    image.addEventListener(
      'error',
      () => {
        // A favicon pruned from the cache, or not an image after all.
        if (this.faviconUrl === faviconUrl) {
          this.icon.replaceChildren(linkIcon());
        }
      },
      { once: true }
    );
    image.src = faviconUrl;
    this.icon.replaceChildren(image);
  }

  update(node: ProseMirrorNode): boolean {
    if (node.type !== this.node.type) {
      return false;
    }
    this.show(node, false);
    return true;
  }

  ignoreMutation(mutation: ViewMutationRecord): boolean {
    return mutation.type !== 'selection';
  }

  destroy(): void {
    this.unsubscribe();
    chipViews.delete(this.dom);
  }
}

export interface LinkChipNodeOptions {
  runtime: BlockEditorRuntime;
}

export const LinkChipNode = Node.create<LinkChipNodeOptions>({
  name: BLOCK_NODES.linkChip,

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
      href: { default: '', rendered: false },
      markdownStyle: { default: LINK_STYLES.bare, rendered: false }
    };
  },

  parseHTML() {
    return [
      {
        tag: CHIP_SELECTOR,
        priority: 60,
        getAttrs: element =>
          linkChipAttributesOfMarkdown(
            element.getAttribute('data-markdown') ?? ''
          ) ?? false
      }
    ];
  },

  /** The clipboard's HTML and `getHTML()`: a plain link showing the URL. */
  renderHTML({ node }) {
    const { href } = linkChipAttributesOf(node);
    const target = chipTargetOf(href);
    return [
      'a',
      {
        class: LINK_CHIP_CLASS,
        'data-link-chip': '',
        'data-markdown': linkChipMarkdown(node),
        rel: 'noopener noreferrer nofollow',
        ...(target === null ? {} : { href: target })
      },
      href
    ];
  },

  renderText({ node }) {
    return linkChipMarkdown(node);
  },

  addNodeView() {
    const { runtime } = this.options;
    return ({ node }) => new LinkChipView(node, runtime);
  },

  addProseMirrorPlugins() {
    const { runtime } = this.options;
    const open = (event: MouseEvent): boolean => {
      const target = chipAt(event.target)?.target ?? null;
      if (target === null) {
        return false;
      }
      event.preventDefault();
      runtime.onOpenLink(target);
      return true;
    };
    return [
      new Plugin({
        key: new PluginKey('linkChipOpen'),
        props: {
          handleDOMEvents: {
            // A single click only selects the chip (ProseMirror's default).
            dblclick: (_view, event) => open(event),
            click: (_view, event) =>
              (event.metaKey || event.ctrlKey) && open(event)
          }
        }
      })
    ];
  }
});

/**
 * Enter on a selected link chip opens its URL (before the list and block
 * keys, which would split the line and delete the chip).
 */
export const LinkChipKeys = Extension.create<LinkChipNodeOptions>({
  name: 'linkChipKeys',

  priority: 1100,

  addOptions() {
    return { runtime: HEADLESS_BLOCK_EDITOR_RUNTIME };
  },

  addKeyboardShortcuts() {
    const { editor } = this;
    const { runtime } = this.options;
    return {
      Enter: () => openSelectedLinkChip(editor.state, runtime)
    };
  }
});
