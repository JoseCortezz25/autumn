import { Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { NodeView } from '@tiptap/pm/view';
import { parseMeetingMarkerLine } from '@/features/meetings';
import { HEADLESS_BLOCK_EDITOR_RUNTIME } from './block-editor-runtime';
import type { BlockEditorRuntime } from './block-editor-runtime';
import { BLOCK_NODES } from './block-schema';

/**
 * A `<!-- meeting: <meeting-id> -->` line (contract §14) as the block editor
 * shows it: the meeting's block (the meetings feature's React organism,
 * mounted into the node). Clicks and typing belong to the block; nothing in
 * it edits the note. The line is kept as written (`markdown`). Removing the
 * block removes only the line: the meeting stays stored.
 */

/** The line a meeting node was written as. */
export function meetingMarkdownOf(node: ProseMirrorNode): string {
  const markdown: unknown = node.attrs.markdown;
  return typeof markdown === 'string' ? markdown : '';
}

class MeetingNodeView implements NodeView {
  dom: HTMLElement;

  private readonly meetingId: string | null;
  private readonly unmount: () => void;

  constructor(node: ProseMirrorNode, runtime: BlockEditorRuntime) {
    this.dom = document.createElement('div');
    this.dom.className = 'block-editor__meeting cm-lp-meeting';
    this.dom.contentEditable = 'false';
    this.meetingId = parseMeetingMarkerLine(meetingMarkdownOf(node));
    this.unmount = this.meetingId
      ? runtime.mountMeetingBlock(this.dom, this.meetingId)
      : () => undefined;
  }

  update(node: ProseMirrorNode): boolean {
    return (
      node.type.name === BLOCK_NODES.meetingEmbed &&
      parseMeetingMarkerLine(meetingMarkdownOf(node)) === this.meetingId
    );
  }

  /** Clicks and typing belong to the meeting block, not to the editor. */
  stopEvent(): boolean {
    return true;
  }

  ignoreMutation(): boolean {
    return true;
  }

  destroy(): void {
    this.unmount();
  }
}

export interface MeetingNodeOptions {
  runtime: BlockEditorRuntime;
}

export const MeetingNode = Node.create<MeetingNodeOptions>({
  name: BLOCK_NODES.meetingEmbed,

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
        tag: 'div[data-meeting-marker]',
        getAttrs: element => {
          const markdown = element.getAttribute('data-meeting-marker') ?? '';
          return parseMeetingMarkerLine(markdown) ? { markdown } : false;
        }
      }
    ];
  },

  renderHTML({ node }) {
    return ['div', { 'data-meeting-marker': meetingMarkdownOf(node) }];
  },

  addNodeView() {
    const { runtime } = this.options;
    return ({ node }) => new MeetingNodeView(node, runtime);
  }
});
