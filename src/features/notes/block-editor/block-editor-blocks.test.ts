// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import {
  caretIn,
  destroyTestEditors,
  markdownOf,
  openTestEditor,
  press,
  type
} from './block-editor-test-harness';
import {
  TURN_INTO_KINDS,
  turnIntoChoices,
  turnUnitInto
} from './block-turn-into';
import type { TurnIntoKind } from './block-turn-into';
import {
  BLOCK_UNIT_KINDS,
  INSERT_SIDES,
  blockUnitAt,
  caretUnit,
  deleteUnitTransaction,
  dropTargetsFor,
  duplicateUnitTransaction,
  insertBlockNextTo,
  moveUnitStepTransaction,
  moveUnitTransaction
} from './block-units';
import type { DropTarget } from './block-units';
import { createBlockEditorExtensions } from './extensions/block-editor-extensions';
import { currentSerialization } from './extensions/markdown-sync';
import { activeSlash, openSlashMenuOnLine } from './extensions/slash-menu';
import { isBlockEditorSafe } from './markdown/block-document';
import { markdownFixtures } from './markdown/markdown-fixtures';
import { segmentMarkdown } from './markdown/markdown-segmenter';

/**
 * Block UX (Phase 4): the units the block handle acts on, drag and drop,
 * the block menu's actions and "+". Every move is checked on the Markdown
 * the note is saved with: the moved block keeps its source byte for byte,
 * only the separators around it change, and one undo brings the note back.
 */

afterEach(destroyTestEditors);

const IMAGE_A =
  '![a|240](notacion-image://3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f)';
const IMAGE_B = '![b](notacion-image://4a3c9d2f-0b5e-4d3c-9f20-1b2c3d4e5f60)';
const DATABASE =
  '~~~notacion-database\n7c1d2e3f-4a5b-4c6d-8e7f-90a1b2c3d4e5\n~~~';

/** Position of the unit holding `text`: its innermost list item, else its top-level block. */
function unitOf(editor: Editor, text: string): number {
  caretIn(editor, text, 0);
  const unit = caretUnit(editor.state);
  if (!unit) {
    throw new Error(`No unit holds "${text}"`);
  }
  return unit.position;
}

/** Position of top-level block `index`. */
function blockAt(editor: Editor, index: number): number {
  let position = 0;
  for (let at = 0; at < index; at += 1) {
    position += editor.state.doc.child(at).nodeSize;
  }
  return position;
}

/** Position of the list holding the item whose text starts the first match of `text`. */
function listOf(editor: Editor, text: string): number {
  const unit = blockUnitAt(editor.state.doc, unitOf(editor, text));
  if (!unit || unit.kind !== BLOCK_UNIT_KINDS.item) {
    throw new Error(`No list item holds "${text}"`);
  }
  return unit.parentPosition;
}

/** Drops the unit at `position` into `target`, as the drag does. */
function drop(editor: Editor, position: number, target: DropTarget): boolean {
  const transaction = moveUnitTransaction(editor.state, position, target);
  if (!transaction) {
    return false;
  }
  editor.view.dispatch(transaction);
  return true;
}

function undo(editor: Editor): void {
  press(editor, 'z', { isMod: true });
}

const TOP = -1;

describe('units', () => {
  it('are top-level blocks and list items at any depth', () => {
    const editor = openTestEditor('Intro\n\n- a\n  - nested\n- b\n');
    const intro = blockUnitAt(editor.state.doc, 0);
    expect(intro?.kind).toBe(BLOCK_UNIT_KINDS.block);
    const nested = blockUnitAt(editor.state.doc, unitOf(editor, 'nested'));
    expect(nested?.kind).toBe(BLOCK_UNIT_KINDS.item);
    expect(nested?.node.textContent).toBe('nested');
    // A list is never a unit of its own below the top level.
    expect(blockUnitAt(editor.state.doc, listOf(editor, 'nested'))).toBeNull();
    expect(blockUnitAt(editor.state.doc, listOf(editor, 'a'))?.kind).toBe(
      BLOCK_UNIT_KINDS.block
    );
  });
});

describe('drag and drop keeps every block as written', () => {
  const NOTE = '__First__\n\n* star item\n\nSetext\n===\n\nLast one\n';

  it('drags a block down, then up again (one undo step each)', () => {
    const editor = openTestEditor(NOTE);
    expect(drop(editor, blockAt(editor, 0), { container: TOP, index: 3 })).toBe(
      true
    );
    expect(markdownOf(editor)).toBe(
      '* star item\n\nSetext\n===\n\n__First__\n\nLast one\n'
    );
    expect(drop(editor, blockAt(editor, 2), { container: TOP, index: 0 })).toBe(
      true
    );
    expect(markdownOf(editor)).toBe(NOTE);
    undo(editor);
    expect(markdownOf(editor)).toBe(
      '* star item\n\nSetext\n===\n\n__First__\n\nLast one\n'
    );
    undo(editor);
    expect(markdownOf(editor)).toBe(NOTE);
  });

  it('moves the first block to the end and the last to the start', () => {
    const first = openTestEditor(NOTE);
    drop(first, blockAt(first, 0), { container: TOP, index: 4 });
    expect(markdownOf(first)).toBe(
      '* star item\n\nSetext\n===\n\nLast one\n\n__First__\n'
    );
    const last = openTestEditor(NOTE);
    drop(last, blockAt(last, 3), { container: TOP, index: 0 });
    expect(markdownOf(last)).toBe(
      'Last one\n\n__First__\n\n* star item\n\nSetext\n===\n'
    );
  });

  it('keeps CRLF blocks and the note line ending', () => {
    const editor = openTestEditor('one\r\n\r\ntwo\r\nlines\r\n\r\nthree\r\n');
    drop(editor, blockAt(editor, 0), { container: TOP, index: 3 });
    expect(markdownOf(editor)).toBe('two\r\nlines\r\n\r\nthree\r\n\r\none\r\n');
  });

  it('moves a table as written', () => {
    const table = '|x|y|\n|-|:-:|\n|1|  2 |';
    const editor = openTestEditor(`Intro\n\n${table}\n\nOutro\n`);
    drop(editor, blockAt(editor, 1), { container: TOP, index: 0 });
    expect(markdownOf(editor)).toBe(`${table}\n\nIntro\n\nOutro\n`);
    // The caret goes into its first header cell.
    expect(editor.state.selection.$from.parent.type.name).toBe('tableHeader');
    expect(editor.state.selection.$from.parent.textContent).toBe('x');
  });

  it('moves a callout as written', () => {
    const callout = '> [!callout blue lightbulb]\n>\n> Body **text**\n>more';
    const editor = openTestEditor(`${callout}\n\nAfter\n`);
    drop(editor, blockAt(editor, 0), { container: TOP, index: 2 });
    expect(markdownOf(editor)).toBe(`After\n\n${callout}\n`);
  });

  it('moves an image row as written', () => {
    const row = `${IMAGE_A}  ${IMAGE_B}`;
    const editor = openTestEditor(`Text\n\n${row}\n`);
    drop(editor, blockAt(editor, 1), { container: TOP, index: 0 });
    expect(markdownOf(editor)).toBe(`${row}\n\nText\n`);
  });

  it('moves a database embed as written', () => {
    const editor = openTestEditor(`# Title\n\n${DATABASE}\n\nNotes\n`);
    drop(editor, blockAt(editor, 1), { container: TOP, index: 3 });
    expect(markdownOf(editor)).toBe(`# Title\n\nNotes\n\n${DATABASE}\n`);
  });

  it('drops a block into a list, splitting it (numbers kept)', () => {
    const editor = openTestEditor('1) one\n2) two\n3) three\n\nAside\n');
    const list = listOf(editor, 'one');
    expect(
      drop(editor, blockAt(editor, 1), { container: list, index: 2 })
    ).toBe(true);
    expect(markdownOf(editor)).toBe('1) one\n2) two\n\nAside\n\n3) three\n');
  });

  it('drags a list item out of its list, as a list of its own', () => {
    const editor = openTestEditor('- a\n- b **bold**\n- c\n\nText\n');
    drop(editor, unitOf(editor, 'b'), { container: TOP, index: 2 });
    expect(markdownOf(editor)).toBe('- a\n- c\n\nText\n\n- b **bold**\n');
  });

  it('drags a numbered item out with its number', () => {
    const editor = openTestEditor('1. a\n2. b\n3. c\n\nText\n');
    drop(editor, unitOf(editor, 'b'), { container: TOP, index: 2 });
    expect(markdownOf(editor)).toBe('1. a\n2. c\n\nText\n\n2. b\n');
  });

  it('moves a list item between lists, nested items with it', () => {
    const editor = openTestEditor(
      '- a\n- b\n  - b1\n  - b2\n\nText\n\n1. x\n2. y\n'
    );
    const ordered = listOf(editor, 'y');
    drop(editor, unitOf(editor, 'b'), { container: ordered, index: 1 });
    expect(markdownOf(editor)).toBe(
      '- a\n\nText\n\n1. x\n2. b\n   - b1\n   - b2\n3. y\n'
    );
  });

  it('turns a task into a plain item in a bullet list, and back', () => {
    const editor = openTestEditor('- [x] done\n\nText\n\n- plain\n');
    drop(editor, unitOf(editor, 'done'), {
      container: listOf(editor, 'plain'),
      index: 1
    });
    expect(markdownOf(editor)).toBe('Text\n\n- plain\n- done\n');
    const back = openTestEditor('- [ ] task\n\nText\n\n- plain\n');
    drop(back, unitOf(back, 'plain'), {
      container: listOf(back, 'task'),
      index: 0
    });
    expect(markdownOf(back)).toBe('- [ ] plain\n- [ ] task\n\nText\n');
  });

  it('moves an item inside its list, and a nested item to its parent level', () => {
    const editor = openTestEditor('- a\n  - a1\n  - a2\n- b\n');
    drop(editor, unitOf(editor, 'a2'), {
      container: listOf(editor, 'a1'),
      index: 0
    });
    expect(markdownOf(editor)).toBe('- a\n  - a2\n  - a1\n- b\n');
    drop(editor, unitOf(editor, 'a1'), {
      container: listOf(editor, 'a'),
      index: 2
    });
    expect(markdownOf(editor)).toBe('- a\n  - a2\n- b\n- a1\n');
  });

  it('never offers a gap that changes nothing, or one inside the dragged item', () => {
    const editor = openTestEditor('- a\n  - a1\n- b\n\nText\n');
    const item = unitOf(editor, 'a');
    const targets = dropTargetsFor(editor.state.doc, item);
    const outer = listOf(editor, 'a');
    const inner = listOf(editor, 'a1');
    expect(targets).not.toContainEqual({ container: outer, index: 0 });
    expect(targets).not.toContainEqual({ container: outer, index: 1 });
    expect(targets.some(target => target.container === inner)).toBe(false);
    // Next to the list it would join when read again: the list's own gaps.
    expect(targets).not.toContainEqual({ container: TOP, index: 1 });
    expect(targets).toContainEqual({ container: TOP, index: 2 });
    const text = unitOf(editor, 'Text');
    const gaps = dropTargetsFor(editor.state.doc, text).filter(
      target => target.side === undefined
    );
    expect(gaps).toEqual([
      { container: TOP, index: 0 },
      { container: outer, index: 1 }
    ]);
  });

  it('drags a task item adjacent to a bullet list as its own task list', () => {
    const source = '- [ ] first\n- [ ] second\n\n- plain\n';
    const editor = openTestEditor(source);
    const first = unitOf(editor, 'first');
    const targets = dropTargetsFor(editor.state.doc, first);
    expect(targets).toContainEqual({ container: TOP, index: 2 });
    expect(drop(editor, first, { container: TOP, index: 2 })).toBe(true);
    const saved = markdownOf(editor) ?? '';
    expect(saved).toBe('- [ ] second\n\n- plain\n\n- [ ] first\n');
    const reloaded = openTestEditor(saved);
    const types: string[] = [];
    reloaded.state.doc.forEach(node => {
      types.push(node.type.name);
    });
    expect(types).toEqual(['taskList', 'bulletList', 'taskList']);
    expect(markdownOf(reloaded)).toBe(saved);
    undo(editor);
    expect(markdownOf(editor)).toBe(source);
  });

  it('refuses a drop that would merge the block into its neighbour', () => {
    // Indented code right after a list would become part of the item.
    const editor = openTestEditor('    code\n\n- item\n');
    const before = markdownOf(editor);
    expect(drop(editor, blockAt(editor, 0), { container: TOP, index: 2 })).toBe(
      false
    );
    expect(markdownOf(editor)).toBe(before);
  });

  it('an untouched note saves nothing', () => {
    const source = '* one\n\n__two__\n';
    const editor = openTestEditor(source);
    dropTargetsFor(editor.state.doc, 0);
    moveUnitTransaction(editor.state, 0, { container: TOP, index: 2 });
    expect(markdownOf(editor)).toBe(source);
  });
});

describe('drag and drop over the corpus', () => {
  const schema = getSchema(createBlockEditorExtensions());
  const corpus = markdownFixtures().flatMap(
    ([name, source]): Array<[string, string]> => [
      [name, source],
      [`${name} (CRLF)`, source.replace(/\n/g, '\r\n')]
    ]
  );

  it.each(corpus)(
    '%s: every block moved first and last keeps every block as written',
    (_name, source) => {
      const sources = segmentMarkdown(source).blocks.map(block => block.source);
      const editor = openTestEditor(source);
      const count = editor.state.doc.childCount;
      let moves = 0;
      for (let index = 0; index < count; index += 1) {
        for (const gap of [0, count]) {
          const position = blockAt(editor, index);
          const transaction = moveUnitTransaction(editor.state, position, {
            container: TOP,
            index: gap
          });
          if (!transaction) {
            continue;
          }
          editor.view.dispatch(transaction);
          moves += 1;
          const markdown = markdownOf(editor) ?? '';
          for (const block of sources) {
            expect(markdown).toContain(block);
          }
          expect(isBlockEditorSafe(markdown, schema)).toBe(true);
          undo(editor);
          expect(markdownOf(editor)).toBe(source);
        }
      }
      // A one-block note has nowhere else to go.
      expect(moves > 0 || count === 1).toBe(true);
    }
  );
});

describe('dragging list items over the corpus', () => {
  const schema = getSchema(createBlockEditorExtensions());
  const corpus = markdownFixtures().filter(([, source]) =>
    /^\s*(?:[-*+]|\d+[.)])\s/m.test(source)
  );

  it.each(corpus)(
    '%s: an item dropped first and last leaves other blocks as written',
    (_name, source) => {
      const editor = openTestEditor(source);
      const listPositions: number[] = [];
      editor.state.doc.forEach((node, offset) => {
        if (node.type.name.endsWith('List')) {
          listPositions.push(offset);
        }
      });
      const others = segmentMarkdown(source).blocks.filter(
        block => !/^\s*(?:[-*+]|\d+[.)])\s/.test(block.source)
      );
      const items: number[] = [];
      editor.state.doc.descendants((node, position) => {
        if (node.type.name === 'listItem' || node.type.name === 'taskItem') {
          items.push(position);
        }
      });
      let moves = 0;
      for (const item of items) {
        const targets = dropTargetsFor(editor.state.doc, item);
        for (const target of [targets[0], targets[targets.length - 1]]) {
          const transaction = target
            ? moveUnitTransaction(editor.state, item, target)
            : null;
          if (!transaction) {
            continue;
          }
          // The blocks holding the item and its target container change;
          // every other block stays.
          const writtenBlocks = currentSerialization(editor.state)?.written;
          const sourceOfTop = (position: number) => {
            const topIndex = editor.state.doc.resolve(position).index(0);
            const entry = writtenBlocks?.find(
              written => written.position === topIndex
            );
            return entry ? source.slice(entry.from, entry.to) : '';
          };
          const changed = new Set([
            sourceOfTop(item),
            ...(target.container >= 0 ? [sourceOfTop(target.container)] : [])
          ]);
          editor.view.dispatch(transaction);
          moves += 1;
          const markdown = markdownOf(editor) ?? '';
          for (const block of others) {
            if (!changed.has(block.source)) {
              expect(markdown).toContain(block.source);
            }
          }
          expect(isBlockEditorSafe(markdown, schema)).toBe(true);
          undo(editor);
          expect(markdownOf(editor)).toBe(source);
        }
      }
      expect(moves > 0 || items.length === 0).toBe(true);
    }
  );
});

describe('block menu actions', () => {
  it('duplicate, move up, move down and delete a block or an item', () => {
    const editor = openTestEditor('A\n\n- x\n- y\n\nB\n');
    const transaction = duplicateUnitTransaction(
      editor.state,
      blockAt(editor, 0)
    );
    editor.view.dispatch(transaction ?? editor.state.tr);
    expect(markdownOf(editor)).toBe('A\n\nA\n\n- x\n- y\n\nB\n');
    editor.view.dispatch(
      moveUnitStepTransaction(editor.state, unitOf(editor, 'y'), -1) ??
        editor.state.tr
    );
    expect(markdownOf(editor)).toBe('A\n\nA\n\n- y\n- x\n\nB\n');
    expect(moveUnitStepTransaction(editor.state, unitOf(editor, 'y'), -1)).toBe(
      null
    );
    editor.view.dispatch(
      moveUnitStepTransaction(editor.state, unitOf(editor, 'B'), -1) ??
        editor.state.tr
    );
    expect(markdownOf(editor)).toBe('A\n\nA\n\nB\n\n- y\n- x\n');
    editor.view.dispatch(
      deleteUnitTransaction(editor.state, blockAt(editor, 0)) ?? editor.state.tr
    );
    expect(markdownOf(editor)).toBe('A\n\nB\n\n- y\n- x\n');
    undo(editor);
    expect(markdownOf(editor)).toBe('A\n\nA\n\nB\n\n- y\n- x\n');
  });

  it('deleting the last item of a list removes the list', () => {
    const editor = openTestEditor('A\n\n- only\n\nB\n');
    editor.view.dispatch(
      deleteUnitTransaction(editor.state, unitOf(editor, 'only')) ??
        editor.state.tr
    );
    expect(markdownOf(editor)).toBe('A\n\nB\n');
  });
});

describe('turn into', () => {
  function turned(source: string, text: string, kind: TurnIntoKind) {
    const editor = openTestEditor(source);
    turnUnitInto(editor, unitOf(editor, text), kind);
    return markdownOf(editor);
  }

  it.each([
    [TURN_INTO_KINDS.heading2, '## Some **bold**\n'],
    [TURN_INTO_KINDS.bulletList, '- Some **bold**\n'],
    [TURN_INTO_KINDS.orderedList, '1. Some **bold**\n'],
    [TURN_INTO_KINDS.taskList, '- [ ] Some **bold**\n'],
    [TURN_INTO_KINDS.quote, '> Some **bold**\n'],
    [TURN_INTO_KINDS.codeBlock, '```\nSome **bold**\n```\n'],
    [TURN_INTO_KINDS.callout, '> [!callout gray info]\n> Some **bold**\n']
  ])('a paragraph into %s', (kind, expected) => {
    expect(turned('Some **bold**\n', 'Some', kind)).toBe(expected);
  });

  it('a heading into text, a list item into text and a heading', () => {
    expect(turned('# Title\n', 'Title', TURN_INTO_KINDS.text)).toBe('Title\n');
    expect(turned('- a\n- b\n- c\n', 'b', TURN_INTO_KINDS.text)).toBe(
      '- a\n\nb\n\n- c\n'
    );
    expect(turned('- a\n- b\n', 'b', TURN_INTO_KINDS.heading1)).toBe(
      '- a\n\n# b\n'
    );
  });

  it('quotes and callouts swap or unwrap with their blocks', () => {
    expect(turned('> one\n>\n> two\n', 'one', TURN_INTO_KINDS.text)).toBe(
      'one\n\ntwo\n'
    );
    expect(turned('> quoted\n', 'quoted', TURN_INTO_KINDS.callout)).toBe(
      '> [!callout gray info]\n> quoted\n'
    );
    expect(
      turned('> [!callout blue info]\n> body\n', 'body', TURN_INTO_KINDS.quote)
    ).toBe('> body\n');
  });

  it('a code block into the blocks its text reads as', () => {
    expect(
      turned('```\n# Head\n\n**b**\n```\n', 'Head', TURN_INTO_KINDS.text)
    ).toBe('# Head\n\n**b**\n');
  });

  it('offers what makes sense, with the current kind checked', () => {
    const editor = openTestEditor(
      `# Title\n\n- item\n\n${IMAGE_A}\n\n| a |\n| - |\n\n> q\n\n\`\`\`\nc\n\`\`\`\n`
    );
    const kindsOf = (position: number) =>
      turnIntoChoices(editor.state.doc, position).map(choice =>
        choice.isCurrent ? `${choice.kind}*` : choice.kind
      );
    expect(kindsOf(blockAt(editor, 0))).toEqual([
      'text',
      'heading1*',
      'heading2',
      'heading3',
      'bulletList',
      'orderedList',
      'taskList',
      'quote',
      'codeBlock',
      'callout'
    ]);
    expect(kindsOf(unitOf(editor, 'item'))).toEqual([
      'text',
      'heading1',
      'heading2',
      'heading3',
      'bulletList*',
      'orderedList',
      'taskList'
    ]);
    expect(kindsOf(blockAt(editor, 2))).toEqual([]);
    expect(kindsOf(blockAt(editor, 3))).toEqual([]);
    expect(kindsOf(blockAt(editor, 4))).toEqual(['text', 'quote*', 'callout']);
    expect(kindsOf(blockAt(editor, 5))).toEqual(['text', 'codeBlock*']);
  });

  it('choosing the current kind changes nothing; a change is one undo step', () => {
    const editor = openTestEditor('## Title\n');
    expect(turnUnitInto(editor, 0, TURN_INTO_KINDS.heading2)).toBe(false);
    turnUnitInto(editor, 0, TURN_INTO_KINDS.codeBlock);
    expect(markdownOf(editor)).toBe('```\nTitle\n```\n');
    undo(editor);
    expect(markdownOf(editor)).toBe('## Title\n');
  });
});

describe('"+" next to a block', () => {
  function add(editor: Editor, position: number, isAbove = false) {
    const inserted = insertBlockNextTo(
      editor.state,
      position,
      isAbove ? INSERT_SIDES.above : INSERT_SIDES.below
    );
    if (!inserted) {
      throw new Error('Nothing inserted');
    }
    editor.view.dispatch(
      inserted.lineStart === null
        ? inserted.transaction
        : openSlashMenuOnLine(inserted.transaction, inserted.lineStart)
    );
  }

  it('adds an empty line below and opens the / menu there', () => {
    const editor = openTestEditor('First\n\nSecond\n');
    add(editor, 0);
    expect(activeSlash(editor.state)?.query).toBe('');
    type(editor, 'head');
    expect(activeSlash(editor.state)?.query).toBe('head');
    press(editor, 'Enter');
    type(editor, 'New');
    expect(markdownOf(editor)).toBe('First\n\n# New\n\nSecond\n');
    expect(activeSlash(editor.state)).toBeNull();
  });

  it('Option-click adds above; Escape leaves the empty line', () => {
    const editor = openTestEditor('First\n\nSecond\n');
    add(editor, blockAt(editor, 1), true);
    expect(activeSlash(editor.state)).not.toBeNull();
    press(editor, 'Escape');
    expect(activeSlash(editor.state)).toBeNull();
    type(editor, 'Middle');
    expect(markdownOf(editor)).toBe('First\n\nMiddle\n\nSecond\n');
  });

  it('uses an empty line as it is, and adds an item next to a list item', () => {
    const editor = openTestEditor('A\n\n\nB\n');
    add(editor, blockAt(editor, 1));
    expect(editor.state.doc.childCount).toBe(3);
    expect(activeSlash(editor.state)).not.toBeNull();
    const list = openTestEditor('- [x] a\n- [x] b\n');
    add(list, unitOf(list, 'a'));
    type(list, 'new');
    expect(markdownOf(list)).toBe('- [x] a\n- [ ] new\n- [x] b\n');
    expect(activeSlash(list.state)).toBeNull();
  });

  it('a typed / turns it into the usual / menu; moving away closes it', () => {
    const editor = openTestEditor('First\n');
    add(editor, 0);
    type(editor, '/');
    expect(activeSlash(editor.state)?.isLineMenu).toBeUndefined();
    const other = openTestEditor('First\n\nSecond\n');
    add(other, 0);
    caretIn(other, 'Second', 2);
    expect(activeSlash(other.state)).toBeNull();
  });
});
