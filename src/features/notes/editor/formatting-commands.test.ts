// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { history, undo } from '@codemirror/commands';
import {
  highlightCommand,
  removeTextColorCommand,
  shortcutHighlightColor,
  textColorCommand
} from './formatting-commands';
import { getLastTextColor } from './last-text-color';
import { toggleHighlight } from './formatting-transforms';
import { DEFAULT_HIGHLIGHT_COLOR, highlightSyntax } from './highlight-syntax';
import { setLastHighlightColor } from './last-highlight-color';

/**
 * The highlight color of `⌘⇧H` in the CodeMirror editor: the selection's
 * own highlight color, otherwise the color last picked in the toolbar.
 */

const views: EditorView[] = [];

afterEach(() => {
  views.splice(0).forEach(view => view.destroy());
  setLastHighlightColor(DEFAULT_HIGHLIGHT_COLOR);
});

function stateOf(doc: string, from: number, to = from): EditorState {
  return EditorState.create({
    doc,
    selection: EditorSelection.single(from, to),
    extensions: [
      markdown({ base: markdownLanguage, extensions: [highlightSyntax] })
    ]
  });
}

/** Runs the `⌘⇧H` transform on `state` and returns the new document. */
function pressShortcut(state: EditorState): string {
  const edit = toggleHighlight(state, shortcutHighlightColor(state));
  return state.update(edit).state.doc.toString();
}

describe('highlight shortcut color', () => {
  it('highlights in yellow by default', () => {
    expect(pressShortcut(stateOf('a word b', 2, 6))).toBe('a ==word== b');
  });

  it('removes a colored highlight instead of turning it yellow', () => {
    const doc = 'a =={blue}word== b';
    expect(pressShortcut(stateOf(doc, 10, 14))).toBe('a word b');
    expect(pressShortcut(stateOf(doc, 12))).toBe('a word b');
  });

  it('applies the color last picked in the toolbar', () => {
    const view = new EditorView({ state: stateOf('a b', 0, 1) });
    views.push(view);
    highlightCommand('green')(view);
    expect(view.state.doc.toString()).toBe('=={green}a== b');
    expect(pressShortcut(stateOf('a b', 2, 3))).toBe('a =={green}b==');
  });
});

describe('text color commands', () => {
  function viewOf(doc: string, from: number, to: number): EditorView {
    const view = new EditorView({
      state: EditorState.create({
        doc,
        selection: EditorSelection.single(from, to),
        extensions: [
          history(),
          markdown({ base: markdownLanguage, extensions: [highlightSyntax] })
        ]
      })
    });
    views.push(view);
    return view;
  }

  it('colors the selection in one undo step and remembers the color', () => {
    const view = viewOf('a word b', 2, 6);
    textColorCommand('purple')(view);
    expect(view.state.doc.toString()).toBe('a =={purple:text}word== b');
    expect(getLastTextColor()).toBe('purple');
    undo(view);
    expect(view.state.doc.toString()).toBe('a word b');
  });

  it('removes the text color around the caret', () => {
    const view = viewOf('=={red:text}word==', 14, 14);
    removeTextColorCommand(view);
    expect(view.state.doc.toString()).toBe('word');
  });
});
