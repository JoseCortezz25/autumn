// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/core';
import {
  LAYOUT_LEFT as LEFT,
  LAYOUT_RIGHT as RIGHT,
  caretIn,
  destroyTestEditors,
  fixedOriginAt,
  hoverAt as hover,
  layOutBlocks as layOut,
  layoutRowTop as rowTop,
  markdownOf,
  nextFrame,
  openTestEditor,
  pointer,
  press,
  setRect,
  testRuntime
} from '../block-editor-test-harness';
import { caretUnit } from '../block-units';
import type { BlockHandleChange } from './block-editor-runtime';
import {
  BLOCK_HANDLE_HOST_CLASS,
  HANDLE_SIZES,
  blockHandleUnit,
  consumeBlockDrag,
  handlePlacement,
  pickDropSlot,
  selectBlockForMenu,
  startBlockDrag,
  unitAtPoint
} from './block-handle';
import type { DropSlot } from './block-handle';
import { stubResizeObserver } from '../resize-observer-stub';

/**
 * The block handle's geometry and pointer handling. happy-dom has no
 * layout, so each test gives the editor's blocks boxes of its own
 * (`layOutBlocks`): block `i` spans 40 px from y = 100 + 50 × i, list items
 * stack inside theirs.
 */

afterEach(() => {
  destroyTestEditors();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Presses ⋮⋮ at (x, y), moves to each point and releases at the last. */
function dragTo(
  editor: Editor,
  from: { x: number; y: number },
  path: Array<{ x: number; y: number }>
): void {
  startBlockDrag(editor.view, pointer('pointerdown', from.x, from.y));
  for (const point of path) {
    document.dispatchEvent(pointer('pointermove', point.x, point.y));
  }
  const last = path[path.length - 1] ?? from;
  document.dispatchEvent(pointer('pointerup', last.x, last.y));
}

function slot(partial: Partial<DropSlot>): DropSlot {
  return {
    container: -1,
    index: 0,
    y: 0,
    left: 0,
    right: 100,
    depth: 0,
    ...partial
  };
}

describe('placement', () => {
  const space = { top: 0, left: 0, bottom: 800, right: 1000 };

  it('sits left of the block, centred on its first line', () => {
    const placement = handlePlacement(
      { left: 200, top: 100, bottom: 126 },
      space
    );
    const width = 2 * HANDLE_SIZES.buttonWidth + HANDLE_SIZES.gap;
    expect(placement).toEqual({
      top: 113 - HANDLE_SIZES.buttonHeight / 2,
      left: 200 - width - HANDLE_SIZES.offset,
      width,
      height: HANDLE_SIZES.buttonHeight,
      isCompact: false
    });
  });

  it('stacks in a narrow gutter and stays inside the pane', () => {
    const placement = handlePlacement(
      { left: 18, top: 100, bottom: 126 },
      space
    );
    expect(placement?.isCompact).toBe(true);
    expect(placement?.left).toBe(0);
  });

  it('hides when the first line is out of sight (or under the find bar)', () => {
    expect(
      handlePlacement({ left: 200, top: 10, bottom: 36 }, { ...space, top: 40 })
    ).toBeNull();
  });
});

describe('drop slots', () => {
  it('picks the nearest line', () => {
    const slots = [slot({ y: 100, index: 0 }), slot({ y: 200, index: 1 })];
    expect(pickDropSlot(slots, 50, 160)?.index).toBe(1);
    expect(pickDropSlot([], 0, 0)).toBeNull();
  });

  it('among lines at one place, the pointer x picks the depth', () => {
    const slots = [
      slot({ y: 300, left: 200, depth: 0, index: 2 }),
      slot({ y: 301, left: 224, depth: 1, container: 10, index: 3 }),
      slot({ y: 300, left: 248, depth: 2, container: 20, index: 1 })
    ];
    expect(pickDropSlot(slots, 260, 300)?.depth).toBe(2);
    expect(pickDropSlot(slots, 230, 300)?.depth).toBe(1);
    expect(pickDropSlot(slots, 150, 300)?.depth).toBe(0);
  });
});

describe('hover', () => {
  it('finds the block under the pointer, and the innermost list item', () => {
    const editor = openTestEditor('Intro\n\n- a\n  - nested\n- b\n\nEnd\n');
    layOut(editor);
    expect(unitAtPoint(editor.view, rowTop(0) + 5)).toBe(0);
    caretIn(editor, 'nested', 0);
    const nested = caretUnit(editor.state)?.position;
    expect(unitAtPoint(editor.view, rowTop(1) + 35)).toBe(nested);
    caretIn(editor, 'a', 0);
    expect(unitAtPoint(editor.view, rowTop(1) + 5)).toBe(
      caretUnit(editor.state)?.position
    );
    // Between two blocks: the nearest one.
    expect(unitAtPoint(editor.view, 1000)).toBe(
      editor.state.doc.content.size - editor.state.doc.lastChild!.nodeSize
    );
  });

  it('shows the handle for the hovered block, also from the left gutter', async () => {
    const changes: BlockHandleChange[] = [];
    const editor = openTestEditor('One\n\nTwo\n', {
      runtime: testRuntime({
        onBlockHandleChange: change => changes.push(change)
      })
    });
    layOut(editor);
    await hover(LEFT - 30, rowTop(1) + 10);
    expect(blockHandleUnit(editor.view)).toBe(5);
    const host = changes[changes.length - 1]?.host;
    expect(host?.classList.contains(BLOCK_HANDLE_HOST_CLASS)).toBe(true);
    expect(host?.hidden).toBe(false);
    // Typing hides it; leaving the editor too.
    editor.view.dom.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'a', bubbles: true })
    );
    expect(blockHandleUnit(editor.view)).toBeNull();
    await hover(LEFT + 10, rowTop(0) + 10);
    expect(blockHandleUnit(editor.view)).toBe(0);
    await hover(RIGHT + 50, rowTop(0) + 10);
    expect(blockHandleUnit(editor.view)).toBeNull();
    expect(changes[changes.length - 1]?.unitPosition).toBeNull();
  });

  it('never shows in a read-only editor', async () => {
    const editor = openTestEditor('One\n');
    editor.setEditable(false);
    layOut(editor);
    await hover(LEFT + 10, rowTop(0) + 10);
    expect(blockHandleUnit(editor.view)).toBeNull();
  });

  it('stays on the block whose menu is open, which is shown selected', async () => {
    const editor = openTestEditor('One\n\nTwo\n');
    layOut(editor);
    await hover(LEFT + 10, rowTop(0) + 10);
    selectBlockForMenu(editor.view, 0);
    await hover(LEFT + 10, rowTop(1) + 10);
    expect(blockHandleUnit(editor.view)).toBe(0);
    expect(
      editor.view.dom.firstElementChild?.classList.contains(
        'block-editor__block--selected'
      )
    ).toBe(true);
    selectBlockForMenu(editor.view, null);
    expect(markdownOf(editor)).toBe('One\n\nTwo\n');
  });
});

describe('when an ancestor is the origin of fixed coordinates', () => {
  it('shifts the handle, the drop line and the dragged copy back', async () => {
    const editor = openTestEditor('One\n\nTwo\n\nThree\n');
    layOut(editor);
    const parent = editor.view.dom.parentElement;
    const find = (selector: string) =>
      parent?.querySelector<HTMLElement>(selector);
    const host = find(`.${BLOCK_HANDLE_HOST_CLASS}`);
    await hover(LEFT + 10, rowTop(1) + 10);
    const { top, left } = host?.style ?? { top: '', left: '' };
    fixedOriginAt(editor, { top: 40, left: 272 });
    await hover(LEFT + 11, rowTop(1) + 10);
    expect(host?.style.top).toBe(`${parseInt(top, 10) - 40}px`);
    expect(host?.style.left).toBe(`${parseInt(left, 10) - 272}px`);
    startBlockDrag(
      editor.view,
      pointer('pointerdown', LEFT - 20, rowTop(1) + 10)
    );
    document.dispatchEvent(pointer('pointermove', LEFT + 40, rowTop(2) + 38));
    const indicator = find('.block-editor__drop-indicator');
    expect(indicator?.style.top).toBe(`${rowTop(2) + 40 - 1 - 40}px`);
    expect(indicator?.style.left).toBe(`${LEFT - 272}px`);
    const ghost = find('.block-editor__drag-ghost');
    expect(ghost?.style.top).toBe(`${rowTop(2) + 28 - 40}px`);
    expect(ghost?.style.left).toBe(`${LEFT + 60 - 272}px`);
    // A line at the edge of a column layout or block is placed the same way.
    document.dispatchEvent(pointer('pointermove', RIGHT - 5, rowTop(2) + 20));
    expect(indicator?.style.top).toBe(`${rowTop(2) - 40}px`);
    expect(indicator?.style.left).toBe(`${RIGHT - 1 - 272}px`);
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    );
  });
});

describe('when the page changes width', () => {
  it('follows its block, and stops observing with the editor', async () => {
    const observers = stubResizeObserver();
    const editor = openTestEditor('One\n\nTwo\n');
    layOut(editor);
    const resize = () => observers.resize(editor.view.dom);
    await hover(LEFT + 10, rowTop(0) + 10);
    const host = editor.view.dom.parentElement?.querySelector<HTMLElement>(
      `.${BLOCK_HANDLE_HOST_CLASS}`
    );
    const before = parseInt(host?.style.left ?? '', 10);
    const block = editor.view.dom.firstElementChild;
    if (!block) {
      throw new Error('No block');
    }
    setRect(block, { top: 100, bottom: 140, left: LEFT - 60 });
    resize();
    await nextFrame();
    expect(parseInt(host?.style.left ?? '', 10)).toBe(before - 60);
    // Typing hid it: text growing the page must not bring it back.
    editor.view.dom.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'a', bubbles: true })
    );
    resize();
    await nextFrame();
    expect(blockHandleUnit(editor.view)).toBeNull();
    const { dom } = editor.view;
    destroyTestEditors();
    expect(observers.isObserved(dom)).toBe(false);
  });

  it('works without ResizeObserver', async () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const editor = openTestEditor('One\n');
    layOut(editor);
    await hover(LEFT + 10, rowTop(0) + 10);
    expect(blockHandleUnit(editor.view)).toBe(0);
  });
});

describe('dragging ⋮⋮', () => {
  it('moves the block where the line shows, as one undo step', async () => {
    const editor = openTestEditor('One\n\nTwo\n\nThree\n');
    layOut(editor);
    await hover(LEFT - 20, rowTop(0) + 10);
    const indicator = editor.view.dom.parentElement?.querySelector<HTMLElement>(
      '.block-editor__drop-indicator'
    );
    startBlockDrag(
      editor.view,
      pointer('pointerdown', LEFT - 20, rowTop(0) + 10)
    );
    document.dispatchEvent(pointer('pointermove', LEFT + 40, rowTop(2) + 38));
    expect(indicator?.hidden).toBe(false);
    expect(indicator?.style.top).toBe(`${rowTop(2) + 40 - 1}px`);
    expect(
      editor.view.dom.firstElementChild?.classList.contains(
        'block-editor__block--dragged'
      )
    ).toBe(true);
    document.dispatchEvent(pointer('pointerup', LEFT + 40, rowTop(2) + 38));
    expect(markdownOf(editor)).toBe('Two\n\nThree\n\nOne\n');
    expect(indicator?.hidden).toBe(true);
    expect(consumeBlockDrag(editor.view)).toBe(true);
    expect(consumeBlockDrag(editor.view)).toBe(false);
    press(editor, 'z', { isMod: true });
    expect(markdownOf(editor)).toBe('One\n\nTwo\n\nThree\n');
  });

  it('a press without moving is a click; Escape cancels a drag', async () => {
    const editor = openTestEditor('One\n\nTwo\n');
    layOut(editor);
    await hover(LEFT - 20, rowTop(0) + 10);
    dragTo(editor, { x: LEFT - 20, y: rowTop(0) + 10 }, [
      { x: LEFT - 18, y: rowTop(0) + 11 }
    ]);
    expect(consumeBlockDrag(editor.view)).toBe(false);
    startBlockDrag(
      editor.view,
      pointer('pointerdown', LEFT - 20, rowTop(0) + 10)
    );
    document.dispatchEvent(pointer('pointermove', LEFT, rowTop(1) + 38));
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    );
    document.dispatchEvent(pointer('pointerup', LEFT, rowTop(1) + 38));
    expect(markdownOf(editor)).toBe('One\n\nTwo\n');
  });

  it('a change to the note while dragging cancels the drop', async () => {
    const editor = openTestEditor('One\n\nTwo\n');
    layOut(editor);
    await hover(LEFT - 20, rowTop(0) + 10);
    startBlockDrag(
      editor.view,
      pointer('pointerdown', LEFT - 20, rowTop(0) + 10)
    );
    document.dispatchEvent(pointer('pointermove', LEFT, rowTop(1) + 38));
    editor.view.dispatch(editor.state.tr.insertText('!', 4));
    document.dispatchEvent(pointer('pointerup', LEFT, rowTop(1) + 38));
    expect(markdownOf(editor)).toBe('One!\n\nTwo\n');
    expect(
      editor.view.dom.querySelector('.block-editor__block--dragged')
    ).toBeNull();
  });

  it('drags a list item between lists, nested items with it', async () => {
    const editor = openTestEditor('- a\n  - a1\n- b\n\nText\n\n* x\n* y\n');
    layOut(editor);
    caretIn(editor, 'a', 0);
    await hover(LEFT, rowTop(0) + 5);
    expect(blockHandleUnit(editor.view)).toBe(
      caretUnit(editor.state)?.position
    );
    // The bullet list spans rows 100–190, "Text" 200–240, the `*` list
    // 250–310: x is 250–280, y 280–310.
    dragTo(editor, { x: LEFT - 20, y: rowTop(0) + 5 }, [
      { x: LEFT + 60, y: 270 },
      { x: LEFT + 60, y: 282 }
    ]);
    // The nested list keeps its own marker.
    expect(markdownOf(editor)).toBe('- b\n\nText\n\n* x\n* a\n  - a1\n* y\n');
  });
});

describe('keyboard', () => {
  it('⇧F10 asks for the menu of the block at the caret', () => {
    const requests: number[] = [];
    const editor = openTestEditor('One\n\n- item\n', {
      runtime: testRuntime({
        onBlockMenuRequest: position => requests.push(position)
      })
    });
    caretIn(editor, 'item', 2);
    expect(press(editor, 'F10', { isShift: true })).toBe(true);
    expect(requests).toEqual([caretUnit(editor.state)?.position]);
    expect(markdownOf(editor)).toBe('One\n\n- item\n');
  });
});
