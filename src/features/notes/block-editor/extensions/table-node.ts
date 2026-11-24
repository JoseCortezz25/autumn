import { Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import type { EditorView, NodeView } from '@tiptap/pm/view';
import { createTableGrid, focusTableCell } from '../../editor/table-grid';
import type { CellTarget } from '../../editor/table-grid';
import type { MarkdownTable, TableAlignment } from '../../model/markdown-table';
import { BLOCK_NODES } from './block-schema';

/**
 * A GFM table, edited like the Live editor's table widget: a grid of plain
 * text cells (Markdown inside a cell shows literally); typing never touches
 * the note, a commit (Enter, Tab, blur) writes the table as one undo step
 * and focus moves to the target cell. The table keeps the Markdown it was
 * written as (`markdown`), so it is written back as is until a cell
 * changes; then it is regenerated, as Live does.
 */

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map(item => (typeof item === 'string' ? item : ''))
    : [];
}

function alignmentOf(value: unknown): TableAlignment {
  return value === 'left' || value === 'center' || value === 'right'
    ? value
    : null;
}

/** The plain-text table a table node holds. */
export function tableModelOf(node: ProseMirrorNode): MarkdownTable {
  const { header, rows, alignments } = node.attrs;
  return {
    header: stringList(header),
    rows: Array.isArray(rows) ? rows.map(stringList) : [],
    alignments: Array.isArray(alignments) ? alignments.map(alignmentOf) : []
  };
}

/**
 * Cell focus to restore once a commit re-creates the table's view. Keyed by
 * the view and the table position, so only that table consumes it.
 */
let pendingFocus: (CellTarget & { view: EditorView; position: number }) | null =
  null;

function sameTable(left: MarkdownTable, right: MarkdownTable): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

class TableNodeView implements NodeView {
  dom: HTMLElement;

  private node: ProseMirrorNode;

  constructor(
    node: ProseMirrorNode,
    private readonly view: EditorView,
    private readonly getPos: () => number | undefined
  ) {
    this.node = node;
    const grid = createTableGrid({
      table: tableModelOf(node),
      commit: (next, focus) => this.commit(next, focus)
    });
    this.dom = grid.dom;
    const position = getPos();
    if (pendingFocus?.view === view && pendingFocus.position === position) {
      const { row, column } = pendingFocus;
      pendingFocus = null;
      requestAnimationFrame(() => focusTableCell(grid.cells[row]?.[column]));
    }
  }

  private commit(next: MarkdownTable, focus: CellTarget | null): boolean {
    const position = this.getPos();
    if (position === undefined || !this.dom.isConnected) {
      return false;
    }
    const node = this.view.state.doc.nodeAt(position);
    if (!node || node.type !== this.node.type) {
      return false;
    }
    pendingFocus = focus ? { ...focus, view: this.view, position } : null;
    const transaction = this.view.state.tr.setNodeMarkup(position, undefined, {
      ...node.attrs,
      header: next.header,
      rows: next.rows,
      alignments: next.alignments
    });
    this.view.dispatch(closeHistory(transaction));
    return true;
  }

  update(node: ProseMirrorNode): boolean {
    if (
      node.type !== this.node.type ||
      !sameTable(tableModelOf(node), tableModelOf(this.node))
    ) {
      return false;
    }
    this.node = node;
    return true;
  }

  /** Events inside the grid belong to the cells, never to the editor. */
  stopEvent(): boolean {
    return true;
  }

  ignoreMutation(): boolean {
    return true;
  }
}

export const TableNode = Node.create({
  name: BLOCK_NODES.table,

  group: 'block',

  atom: true,

  selectable: true,

  draggable: false,

  addAttributes() {
    return {
      header: { default: [], rendered: false },
      rows: { default: [], rendered: false },
      alignments: { default: [], rendered: false },
      /** The table as written (`''` for a table made in the editor). */
      markdown: { default: '', rendered: false }
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-markdown-table]',
        getAttrs: element => {
          try {
            const parsed: unknown = JSON.parse(
              element.getAttribute('data-markdown-table') ?? ''
            );
            return parsed && typeof parsed === 'object' ? parsed : false;
          } catch {
            return false;
          }
        }
      }
    ];
  },

  renderHTML({ node }) {
    return ['div', { 'data-markdown-table': JSON.stringify(node.attrs) }];
  },

  addNodeView() {
    return ({ node, view, getPos }) => new TableNodeView(node, view, getPos);
  }
});
