import { Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import type { EditorView, NodeView, ViewMutationRecord } from '@tiptap/pm/view';
import {
  DEFAULT_CALLOUT_COLOR,
  DEFAULT_CALLOUT_ICON,
  parseCalloutMarker,
  replaceCalloutMarkerLine
} from '../../model/callout';
import type { CalloutMarker } from '../../model/callout';
import { HEADLESS_BLOCK_EDITOR_RUNTIME } from './block-editor-runtime';
import type { BlockEditorRuntime } from './block-editor-runtime';
import { BLOCK_NODES, MARKDOWN_STYLE_DEFAULTS } from './block-schema';

/**
 * `> [!callout <color> <icon>]` and its quoted body, as the Live editor
 * shows it: a tinted box in its color with the callout header (the icon,
 * which opens the emoji picker, and the pencil color menu) over the first
 * body line, and an editable body. The marker line is kept as written
 * (`marker`); a new color or icon rewrites only that line, like Live.
 */

/** The marker of a callout node (defaults for an unreadable one). */
export function calloutMarkerOf(node: ProseMirrorNode): CalloutMarker {
  const line = node.attrs.marker;
  return (
    (typeof line === 'string' ? parseCalloutMarker(line) : null) ?? {
      color: DEFAULT_CALLOUT_COLOR,
      icon: DEFAULT_CALLOUT_ICON
    }
  );
}

function markerLineOf(node: ProseMirrorNode): string {
  const line = node.attrs.marker;
  return typeof line === 'string'
    ? line
    : MARKDOWN_STYLE_DEFAULTS.calloutMarker;
}

const CALLOUT_CLASS = 'block-editor__callout';

class CalloutNodeView implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;

  private node: ProseMirrorNode;
  private header: HTMLElement;
  private unmountHeader: () => void;

  constructor(
    node: ProseMirrorNode,
    private readonly view: EditorView,
    private readonly getPos: () => number | undefined,
    private readonly runtime: BlockEditorRuntime
  ) {
    this.node = node;
    this.dom = document.createElement('div');
    this.dom.dataset.callout = '';
    this.contentDOM = document.createElement('div');
    this.contentDOM.className = `${CALLOUT_CLASS}-body`;
    this.header = document.createElement('div');
    this.unmountHeader = () => undefined;
    this.dom.append(this.contentDOM);
    this.renderHeader();
  }

  private renderHeader(): void {
    const marker = calloutMarkerOf(this.node);
    this.dom.className = `${CALLOUT_CLASS} ${CALLOUT_CLASS}--${marker.color}`;
    const header = document.createElement('div');
    header.className = `${CALLOUT_CLASS}-header`;
    header.contentEditable = 'false';
    if (this.header.parentNode === this.dom) {
      this.header.replaceWith(header);
    } else {
      this.dom.prepend(header);
    }
    this.header = header;
    this.unmountHeader();
    this.unmountHeader = this.runtime.mountCalloutHeader(header, {
      marker,
      onChange: next => this.changeMarker(next),
      onActivate: () => this.focusBody()
    });
  }

  /** Rewrites only the marker line. */
  private changeMarker(marker: CalloutMarker): void {
    const position = this.getPos();
    if (position === undefined) {
      return;
    }
    const node = this.view.state.doc.nodeAt(position);
    if (!node || node.type.name !== BLOCK_NODES.callout) {
      return;
    }
    const line = markerLineOf(node);
    const next = replaceCalloutMarkerLine(line, marker);
    if (next === line) {
      return;
    }
    this.view.dispatch(
      this.view.state.tr.setNodeMarkup(position, undefined, {
        ...node.attrs,
        marker: next
      })
    );
  }

  /** A click on the empty header background: the caret goes to the body. */
  private focusBody(): void {
    const position = this.getPos();
    if (position === undefined) {
      return;
    }
    const { state } = this.view;
    this.view.dispatch(
      state.tr
        .setSelection(TextSelection.near(state.doc.resolve(position + 1)))
        .scrollIntoView()
    );
    this.view.focus();
  }

  update(node: ProseMirrorNode): boolean {
    if (node.type !== this.node.type) {
      return false;
    }
    const isNewMarker = markerLineOf(node) !== markerLineOf(this.node);
    this.node = node;
    if (isNewMarker) {
      this.renderHeader();
    }
    return true;
  }

  /** The header (icon, color menu, emoji picker) handles its own events. */
  stopEvent(event: Event): boolean {
    return (
      event.target instanceof window.Node && this.header.contains(event.target)
    );
  }

  ignoreMutation(mutation: ViewMutationRecord): boolean {
    if (mutation.type === 'selection') {
      return this.header.contains(mutation.target);
    }
    return !this.contentDOM.contains(mutation.target);
  }

  destroy(): void {
    this.unmountHeader();
  }
}

export interface CalloutNodeOptions {
  runtime: BlockEditorRuntime;
}

export const CalloutNode = Node.create<CalloutNodeOptions>({
  name: BLOCK_NODES.callout,

  group: 'block',

  content: 'block+',

  defining: true,

  addOptions() {
    return { runtime: HEADLESS_BLOCK_EDITOR_RUNTIME };
  },

  addAttributes() {
    return {
      /** The marker line as written (`> [!callout blue lightbulb]`). */
      marker: {
        default: MARKDOWN_STYLE_DEFAULTS.calloutMarker,
        rendered: false,
        keepOnSplit: true
      },
      /** Body lines start with `> ` or `>`. */
      bodyPrefix: {
        default: MARKDOWN_STYLE_DEFAULTS.calloutBodyPrefix,
        rendered: false,
        keepOnSplit: true
      },
      /** A blank `>` line sits between the marker and the body. */
      isSpaced: { default: false, rendered: false, keepOnSplit: true },
      /** No blank line between the body's blocks. */
      tight: { default: false, rendered: false, keepOnSplit: true }
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-callout]',
        getAttrs: element => ({
          marker:
            element.getAttribute('data-marker') ??
            MARKDOWN_STYLE_DEFAULTS.calloutMarker
        }),
        contentElement: `.${CALLOUT_CLASS}-body`
      }
    ];
  },

  renderHTML({ node }) {
    return [
      'div',
      { 'data-callout': '', 'data-marker': markerLineOf(node) },
      ['div', { class: `${CALLOUT_CLASS}-body` }, 0]
    ];
  },

  addNodeView() {
    const { runtime } = this.options;
    return ({ node, view, getPos }) =>
      new CalloutNodeView(node, view, getPos, runtime);
  }
});
