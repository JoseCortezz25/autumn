// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { Editor, getSchema } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { createBlockEditorExtensions } from './extensions/block-editor-extensions';
import { toggleTouchedTasks } from './extensions/block-editor-keymap';
import {
  currentMarkdown,
  currentSerialization,
  markdownSyncKey,
  replaceMarkdownTransaction
} from './extensions/markdown-sync';
import {
  BLOCK_ORIGINS,
  isBlockEditorSafe,
  loadBlockDocument,
  topLevelNodes
} from './markdown/block-document';
import { withRegeneratedTable } from './block-editor-test-harness';
import { countLineBreaks } from './markdown/line-endings';
import { markdownFixtures } from './markdown/markdown-fixtures';
import { BLOCK_KINDS, segmentMarkdown } from './markdown/markdown-segmenter';

/**
 * The whole block editor pipeline on a real Tiptap editor: a note loaded
 * from Markdown and written back must be byte-identical while untouched, and
 * an edit must change only the edited block.
 */

const FIXTURES = markdownFixtures();

const CORPUS: Array<[string, string]> = FIXTURES.flatMap(
  ([name, source]): Array<[string, string]> => [
    [name, source],
    [`${name} (CRLF)`, source.replace(/\n/g, '\r\n')]
  ]
);

const schema = getSchema(createBlockEditorExtensions());

const editors: Editor[] = [];

afterEach(() => {
  while (editors.length > 0) {
    editors.pop()?.destroy();
  }
});

/** A block editor loaded with `markdown`, as the Live editor creates it. */
function openEditor(markdown: string): Editor {
  const loaded = loadBlockDocument(markdown, schema);
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: createBlockEditorExtensions({
      initialMarkdown: loaded.segmented
    }),
    content: { type: 'doc', content: loaded.content }
  });
  editors.push(editor);
  return editor;
}

function markdownOf(editor: Editor): string | null {
  return currentMarkdown(editor.state);
}

/** Document position of the first text position inside top-level node `index`. */
function firstTextPosition(doc: ProseMirrorNode, index: number): number | null {
  let offset = 0;
  for (let at = 0; at < index; at += 1) {
    offset += doc.child(at).nodeSize;
  }
  const node = doc.child(index);
  if (node.isTextblock) {
    return offset + 1;
  }
  let found: number | null = null;
  node.descendants((child, position) => {
    if (found !== null) {
      return false;
    }
    if (child.isTextblock) {
      found = offset + 1 + position + 1;
      return false;
    }
    return true;
  });
  return found;
}

/** A character no fixture contains, typed to edit a block. */
const MARKER = '\uE000';

/** Inserts an unmarked `MARKER` at the start of top-level node `index`. */
function insertMarker(editor: Editor, index: number): boolean {
  const position = firstTextPosition(editor.state.doc, index);
  if (position === null) {
    return false;
  }
  editor.view.dispatch(
    editor.state.tr.insert(position, editor.schema.text(MARKER))
  );
  return true;
}

describe('block editor round trip (Tiptap)', () => {
  it('has fixtures', () => {
    expect(FIXTURES.length).toBeGreaterThanOrEqual(18);
  });

  it.each(CORPUS)('writes an untouched note back as is: %s', (_, source) => {
    expect(isBlockEditorSafe(source, schema)).toBe(true);
    expect(markdownOf(openEditor(source))).toBe(source);
  });

  it.each(CORPUS)(
    'rewrites only the edited block, for every block: %s',
    (_, source) => {
      const { blocks, separators } = segmentMarkdown(source);
      const loaded = loadBlockDocument(source, schema);
      const positions = loaded.origins
        .map((origin, position) => ({ origin, position }))
        .filter(entry => entry.origin !== BLOCK_ORIGINS.spacer)
        .map(entry => entry.position);
      blocks.forEach((block, index) => {
        const editor = openEditor(source);
        const position = firstTextPosition(editor.state.doc, positions[index]);
        if (position === null) {
          return;
        }
        const isEmpty =
          editor.state.doc.resolve(position).parent.content.size === 0;
        insertMarker(editor, positions[index]);
        const serialized = currentSerialization(editor.state);
        const written = serialized?.markdown ?? '';
        const sourceOf = (at: number) => {
          const range = serialized?.written.find(
            entry => entry.position === positions[at]
          );
          return range ? written.slice(range.from, range.to) : null;
        };
        blocks.forEach((other, otherIndex) => {
          if (otherIndex !== index) {
            // Every other block keeps its exact bytes.
            expect(sourceOf(otherIndex)).toBe(other.source);
          }
        });
        // An edited table is regenerated (P-TBL-09); any other block keeps
        // its style.
        const isTable = block.kind === BLOCK_KINDS.table;
        const edited = isTable
          ? withRegeneratedTable(block.source, block.source)
          : block.source;
        if (!isEmpty) {
          // One typed character: the edited block keeps its style.
          expect(sourceOf(index)?.replace(MARKER, '')).toBe(edited);
        }
        const isLoose = (separator: string | undefined) =>
          separator === undefined || countLineBreaks(separator) > 1;
        if (
          !isEmpty &&
          isLoose(separators[index - 1]) &&
          isLoose(separators[index])
        ) {
          expect(written.replace(MARKER, '')).toBe(
            isTable ? withRegeneratedTable(source, block.source) : source
          );
        }
        editor.destroy();
      });
    }
  );

  it.each(CORPUS)(
    'comes back byte for byte after typing and deleting: %s',
    (_, source) => {
      const editor = openEditor(source);
      const nodes = topLevelNodes(editor.state.doc);
      nodes.forEach((_node, index) => {
        const position = firstTextPosition(editor.state.doc, index);
        if (position === null) {
          return;
        }
        editor.view.dispatch(
          editor.state.tr.insert(position, editor.schema.text('X'))
        );
        editor.view.dispatch(editor.state.tr.delete(position, position + 1));
      });
      expect(markdownOf(editor)).toBe(source);
    }
  );
});

describe('block editor editing', () => {
  it('starts an empty note with one empty paragraph and writes typed text', () => {
    const editor = openEditor('');
    expect(editor.state.doc.childCount).toBe(1);
    expect(markdownOf(editor)).toBe('');
    editor.view.dispatch(editor.state.tr.insertText('hello', 1));
    expect(markdownOf(editor)).toBe('hello');
  });

  it('toggles a task by changing one character', () => {
    const source = '# Tasks\n\n- [ ] first\n- [ ] second\n  - [x] nested\n';
    const editor = openEditor(source);
    let target = -1;
    editor.state.doc.descendants((node, at) => {
      if (target === -1 && node.isText && node.text === 'second') {
        target = at + 2;
      }
    });
    editor.view.dispatch(
      editor.state.tr.setSelection(
        TextSelection.create(editor.state.doc, target)
      )
    );
    expect(
      toggleTouchedTasks(editor.state, transaction =>
        editor.view.dispatch(transaction)
      )
    ).toBe(true);
    expect(markdownOf(editor)).toBe(
      '# Tasks\n\n- [ ] first\n- [x] second\n  - [x] nested\n'
    );
  });

  it('undo restores the exact source', () => {
    const source = '* star list\n* second\n\nPara with ++under++ text\n';
    const editor = openEditor(source);
    insertMarker(editor, 0);
    insertMarker(editor, 1);
    expect(markdownOf(editor)).not.toBe(source);
    editor.commands.undo();
    editor.commands.undo();
    expect(markdownOf(editor)).toBe(source);
  });

  it('writes a new block in the note line ending', () => {
    const source = 'first\r\n\r\nsecond\r\n';
    const editor = openEditor(source);
    const end = editor.state.doc.content.size;
    editor.view.dispatch(
      editor.state.tr.insert(
        end,
        editor.schema.nodes.paragraph.create(null, editor.schema.text('third'))
      )
    );
    expect(markdownOf(editor)).toBe('first\r\n\r\nsecond\r\n\r\nthird\r\n');
  });

  it('keeps [taskList, spacer, spacer, bulletList] symmetric across save and reload', () => {
    const editor = openEditor('- [ ] first\n- [ ] second\n');
    const { paragraph, bulletList, listItem } = editor.schema.nodes;
    const bullet = bulletList.create(null, [
      listItem.create(null, [
        paragraph.create(null, editor.schema.text('plain'))
      ])
    ]);
    const end = editor.state.doc.content.size;
    editor.view.dispatch(
      editor.state.tr.insert(end, [
        paragraph.create(),
        paragraph.create(),
        bullet
      ])
    );
    const saved = markdownOf(editor) ?? '';
    expect(saved).toBe('- [ ] first\n- [ ] second\n\n\n\n- plain\n');
    expect(isBlockEditorSafe(saved, schema)).toBe(true);

    const reloaded = openEditor(saved);
    const types = topLevelNodes(reloaded.state.doc).map(node => node.type.name);
    expect(types).toEqual(['taskList', 'paragraph', 'paragraph', 'bulletList']);
    expect(markdownOf(reloaded)).toBe(saved);
  });
});

describe('external content replace', () => {
  it('replaces only the changed blocks and rebuilds the source map', () => {
    const before = '# Title\n\nFirst *para*\n\nSecond para\n';
    const after = '# Title\n\nFirst *para* edited elsewhere\n\nSecond para\n';
    const editor = openEditor(before);
    const title = editor.state.doc.child(0);
    const second = editor.state.doc.child(2);
    const transaction = replaceMarkdownTransaction(editor.state, after);
    transaction.setMeta('addToHistory', false);
    editor.view.dispatch(transaction);
    expect(markdownOf(editor)).toBe(after);
    expect(editor.state.doc.child(0)).toBe(title);
    expect(editor.state.doc.child(2)).toBe(second);
    insertMarker(editor, 2);
    expect(markdownOf(editor)).toBe(
      `# Title\n\nFirst *para* edited elsewhere\n\n${MARKER}Second para\n`
    );
  });

  it('keeps the selection in an unchanged block', () => {
    const editor = openEditor('Alpha\n\nBeta\n');
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 3))
    );
    editor.view.dispatch(
      replaceMarkdownTransaction(editor.state, 'Alpha\n\nBeta changed\n')
    );
    expect(editor.state.selection.from).toBe(3);
    expect(markdownOf(editor)).toBe('Alpha\n\nBeta changed\n');
  });

  it('loads a note with no blocks in common', () => {
    const editor = openEditor('One\n');
    editor.view.dispatch(
      replaceMarkdownTransaction(editor.state, '- a\n- b\n\n\n> q\n')
    );
    expect(markdownOf(editor)).toBe('- a\n- b\n\n\n> q\n');
    expect(markdownSyncKey.getState(editor.state)?.sourceMap).not.toBeNull();
  });
});

describe('block spacing decorations', () => {
  function classesOf(editor: Editor): string[] {
    const set = markdownSyncKey.getState(editor.state)?.decorations;
    return (set?.find() ?? []).map(
      decoration =>
        `${decoration.from}:${
          (decoration as unknown as { type: { attrs: { class: string } } }).type
            .attrs.class
        }`
    );
  }

  it('marks blocks written without a blank line before them, and spacers', () => {
    const editor = openEditor('# Heading\nText right below\n\n\nAfter a gap\n');
    const doc = editor.state.doc;
    const second = doc.child(0).nodeSize;
    const spacer = second + doc.child(1).nodeSize;
    expect(classesOf(editor)).toEqual([
      `${second}:block-editor__tight`,
      `${spacer}:block-editor__spacer`
    ]);
  });
});
