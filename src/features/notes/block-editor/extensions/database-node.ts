import { Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { NodeView } from '@tiptap/pm/view';
import { parseDatabaseFence } from '@/features/databases';
import { HEADLESS_BLOCK_EDITOR_RUNTIME } from './block-editor-runtime';
import type { BlockEditorRuntime } from './block-editor-runtime';
import { BLOCK_NODES } from './block-schema';

/**
 * A `notacion-database` fence as the Live editor shows it: the embedded
 * database table (the databases feature's React organism, mounted into the
 * node), never its source. Clicks and typing belong to the table; database
 * edits never change the note. The fence is kept as written (`markdown`).
 */

/** The fence a database node was written as. */
export function databaseFenceOf(node: ProseMirrorNode): string {
  const fence: unknown = node.attrs.markdown;
  return typeof fence === 'string' ? fence : '';
}

class DatabaseNodeView implements NodeView {
  dom: HTMLElement;

  private readonly databaseId: string | null;
  private readonly unmount: () => void;

  constructor(node: ProseMirrorNode, runtime: BlockEditorRuntime) {
    this.dom = document.createElement('div');
    this.dom.className = 'block-editor__database cm-lp-database';
    this.dom.contentEditable = 'false';
    this.databaseId = parseDatabaseFence(databaseFenceOf(node));
    this.unmount = this.databaseId
      ? runtime.mountDatabaseBlock(this.dom, this.databaseId)
      : () => undefined;
  }

  update(node: ProseMirrorNode): boolean {
    return (
      node.type.name === BLOCK_NODES.databaseEmbed &&
      parseDatabaseFence(databaseFenceOf(node)) === this.databaseId
    );
  }

  /** Clicks and typing belong to the table, not to the editor. */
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

export interface DatabaseNodeOptions {
  runtime: BlockEditorRuntime;
}

export const DatabaseNode = Node.create<DatabaseNodeOptions>({
  name: BLOCK_NODES.databaseEmbed,

  group: 'block',

  atom: true,

  selectable: true,

  draggable: false,

  addOptions() {
    return { runtime: HEADLESS_BLOCK_EDITOR_RUNTIME };
  },

  addAttributes() {
    return {
      /** The fence as written (opening line, database id, closing line). */
      markdown: { default: '', rendered: false }
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-database-fence]',
        getAttrs: element => {
          const markdown = element.getAttribute('data-database-fence') ?? '';
          return parseDatabaseFence(markdown) ? { markdown } : false;
        }
      }
    ];
  },

  renderHTML({ node }) {
    return ['div', { 'data-database-fence': databaseFenceOf(node) }];
  },

  addNodeView() {
    const { runtime } = this.options;
    return ({ node }) => new DatabaseNodeView(node, runtime);
  }
});
