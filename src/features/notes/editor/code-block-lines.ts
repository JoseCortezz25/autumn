import { syntaxTree } from '@codemirror/language';
import type { Range } from '@codemirror/state';
import { Decoration, ViewPlugin } from '@codemirror/view';
import type { DecorationSet, EditorView, ViewUpdate } from '@codemirror/view';

/**
 * Line class on the body lines of fenced code blocks (fence rows excluded),
 * in both raw and live mode. Syntax-token colors are scoped to it, so the
 * highlighting of nested languages never restyles Markdown outside code.
 */
export const CODE_LINE_CLASS = 'cm-code-line';

const codeLine = Decoration.line({ class: CODE_LINE_CLASS });

function buildCodeLines(view: EditorView): DecorationSet {
  const { state } = view;
  const ranges: Range<Decoration>[] = [];
  const tree = syntaxTree(state);
  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter: ref => {
        if (ref.name !== 'FencedCode') {
          return undefined;
        }
        const first = state.doc.lineAt(ref.from).number;
        const marks = ref.node.getChildren('CodeMark');
        const closing = marks.length > 1 ? marks[marks.length - 1] : null;
        const closingLine = closing
          ? state.doc.lineAt(closing.from).number
          : null;
        const bodyEnd =
          closingLine !== null && closingLine > first
            ? closingLine - 1
            : state.doc.lineAt(ref.to).number;
        for (let number = first + 1; number <= bodyEnd; number += 1) {
          const line = state.doc.line(number);
          if (line.from >= from && line.from <= to) {
            ranges.push(codeLine.range(line.from));
          }
        }
        return false;
      }
    });
  }
  return Decoration.set(ranges, true);
}

export const codeBlockLines = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = buildCodeLines(view);
    }

    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        syntaxTree(update.state) !== syntaxTree(update.startState)
      ) {
        this.decorations = buildCodeLines(update.view);
      }
    }
  },
  { decorations: plugin => plugin.decorations }
);
