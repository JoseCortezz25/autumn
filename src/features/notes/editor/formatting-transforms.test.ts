import { describe, expect, it } from 'vitest';
import { EditorSelection, EditorState } from '@codemirror/state';
import {
  insertNewlineContinueMarkup,
  markdown,
  markdownLanguage
} from '@codemirror/lang-markdown';
import {
  INLINE_FORMATS,
  LIST_KINDS,
  activeFormats,
  exitEmptyListItem,
  indentListItems,
  insertHorizontalRule,
  insertLink,
  insertTable,
  insertWikilink,
  parseLine,
  removeHighlight,
  removeTextColor,
  toggleBlockquote,
  toggleCodeBlock,
  toggleHeading,
  toggleHighlight,
  toggleInlineFormat,
  toggleList,
  toggleTextColor
} from './formatting-transforms';
import type { FormattingEdit } from './formatting-transforms';
import { highlightSyntax } from './highlight-syntax';
import type { HighlightColor } from './highlight-syntax';
import { underlineSyntax } from './underline-syntax';

/**
 * Documents are written with `|` for the caret, or `«`…`»` for a selection
 * (anchor at `«`). Several carets/selections make a multi-range selection.
 */
function stateOf(marked: string): EditorState {
  let doc = '';
  const ranges: ReturnType<typeof EditorSelection.range>[] = [];
  let anchor: number | null = null;
  for (const char of marked) {
    if (char === '|') {
      ranges.push(EditorSelection.cursor(doc.length));
    } else if (char === '«') {
      anchor = doc.length;
    } else if (char === '»' && anchor !== null) {
      ranges.push(EditorSelection.range(anchor, doc.length));
      anchor = null;
    } else {
      doc += char;
    }
  }
  return EditorState.create({
    doc,
    selection: EditorSelection.create(
      ranges.length > 0 ? ranges : [EditorSelection.cursor(0)]
    ),
    extensions: [
      EditorState.allowMultipleSelections.of(true),
      EditorState.lineSeparator.of('\n'),
      markdown({
        base: markdownLanguage,
        extensions: [highlightSyntax, underlineSyntax]
      })
    ]
  });
}

/** Renders a state back to the marked notation. */
function show(state: EditorState): string {
  const doc = state.doc.toString();
  const marks: { pos: number; text: string }[] = [];
  for (const range of state.selection.ranges) {
    if (range.empty) {
      marks.push({ pos: range.head, text: '|' });
    } else {
      marks.push({ pos: range.from, text: '«' });
      marks.push({ pos: range.to, text: '»' });
    }
  }
  marks.sort((a, b) => b.pos - a.pos);
  let out = doc;
  for (const mark of marks) {
    out = out.slice(0, mark.pos) + mark.text + out.slice(mark.pos);
  }
  return out;
}

function apply(
  marked: string,
  transform: (state: EditorState) => FormattingEdit | null
): string {
  const state = stateOf(marked);
  const edit = transform(state);
  if (!edit) {
    return show(state);
  }
  return show(state.update(edit).state);
}

const bold = (state: EditorState) =>
  toggleInlineFormat(state, INLINE_FORMATS.bold);
const italic = (state: EditorState) =>
  toggleInlineFormat(state, INLINE_FORMATS.italic);
const strike = (state: EditorState) =>
  toggleInlineFormat(state, INLINE_FORMATS.strike);
const underline = (state: EditorState) =>
  toggleInlineFormat(state, INLINE_FORMATS.underline);
const code = (state: EditorState) =>
  toggleInlineFormat(state, INLINE_FORMATS.code);

describe('toggleInlineFormat', () => {
  it('wraps a selection and keeps the text selected', () => {
    expect(apply('a «word» b', bold)).toBe('a **«word»** b');
    expect(apply('a «word» b', italic)).toBe('a *«word»* b');
    expect(apply('a «word» b', strike)).toBe('a ~~«word»~~ b');
    expect(apply('a «word» b', underline)).toBe('a ++«word»++ b');
    expect(apply('a «word» b', code)).toBe('a `«word»` b');
  });

  it('unwraps when the markers are just outside the selection', () => {
    expect(apply('a **«word»** b', bold)).toBe('a «word» b');
    expect(apply('a *«word»* b', italic)).toBe('a «word» b');
    expect(apply('a ~~«word»~~ b', strike)).toBe('a «word» b');
    expect(apply('a ++«word»++ b', underline)).toBe('a «word» b');
    expect(apply('a `«word»` b', code)).toBe('a «word» b');
  });

  it('unwraps when the selection includes the markers', () => {
    expect(apply('a «**word**» b', bold)).toBe('a «word» b');
  });

  it('detects underscore emphasis when un-toggling, writes asterisks', () => {
    expect(apply('a _«word»_ b', italic)).toBe('a «word» b');
    expect(apply('a __«word»__ b', bold)).toBe('a «word» b');
  });

  it('never reads bold as italic, and combines both', () => {
    expect(apply('a **«word»** b', italic)).toBe('a ***«word»*** b');
    expect(apply('a ***«word»*** b', italic)).toBe('a **«word»** b');
    expect(apply('a ***«word»*** b', bold)).toBe('a *«word»* b');
  });

  it('wraps only the trimmed text, never surrounding spaces', () => {
    expect(apply('a« word »b', bold)).toBe('a« **word** »b');
  });

  it('wraps the word at an empty caret, keeping the caret in place', () => {
    expect(apply('a wo|rd b', bold)).toBe('a **wo|rd** b');
    expect(apply('a |word b', italic)).toBe('a *|word* b');
  });

  it('unwraps an enclosing span from a caret inside it', () => {
    expect(apply('a **some wo|rds** b', bold)).toBe('a some wo|rds b');
  });

  it('inserts an empty pair at a caret outside words, and removes it again', () => {
    expect(apply('a | b', bold)).toBe('a **|** b');
    expect(apply('a **|** b', bold)).toBe('a | b');
    expect(apply('a | b', code)).toBe('a `|` b');
  });

  it('wraps each line of a multi-line selection after its block marker', () => {
    expect(apply('«- one\n- two»', bold)).toBe('«- **one**\n- **two**»');
    expect(apply('«# Title\nbody»', italic)).toBe('«# *Title*\n*body*»');
  });

  it('handles several selection ranges at once', () => {
    expect(apply('«a» and «b»', bold)).toBe('**«a»** and **«b»**');
    expect(apply('x|y and z|w', strike)).toBe('~~x|y~~ and ~~z|w~~');
  });

  it('round-trips: toggling twice restores the source', () => {
    for (const source of ['Some «text» here', 'x *«y»* z', '«multi\nline»']) {
      for (const transform of [bold, italic, strike, code]) {
        const once = apply(source, transform);
        expect(apply(once, transform)).toBe(source);
      }
    }
  });
});

describe('toggleHeading', () => {
  it('adds, replaces and removes a heading level', () => {
    expect(apply('Ti|tle', state => toggleHeading(state, 2))).toBe('## Ti|tle');
    expect(apply('# Ti|tle', state => toggleHeading(state, 2))).toBe(
      '## Ti|tle'
    );
    expect(apply('## Ti|tle', state => toggleHeading(state, 2))).toBe('Ti|tle');
  });

  it('puts the caret after the marker on an empty line', () => {
    expect(apply('|', state => toggleHeading(state, 1))).toBe('# |');
  });

  it('applies to every selected line and turns list items into headings', () => {
    expect(apply('«a\n- b»', state => toggleHeading(state, 3))).toBe(
      '«### a\n### b»'
    );
  });

  it('keeps blockquote prefixes', () => {
    expect(apply('> quo|te', state => toggleHeading(state, 1))).toBe(
      '> # quo|te'
    );
  });
});

describe('toggleList', () => {
  const bullet = (state: EditorState) => toggleList(state, LIST_KINDS.bullet);
  const ordered = (state: EditorState) => toggleList(state, LIST_KINDS.ordered);
  const task = (state: EditorState) => toggleList(state, LIST_KINDS.task);

  it('adds and removes bullet markers, skipping blank lines', () => {
    expect(apply('«a\n\nb»', bullet)).toBe('«- a\n\n- b»');
    expect(apply('«- a\n\n- b»', bullet)).toBe('«a\n\nb»');
  });

  it('numbers ordered items and continues a list above', () => {
    expect(apply('«a\nb\nc»', ordered)).toBe('«1. a\n2. b\n3. c»');
    expect(apply('1. a\n«b\nc»', ordered)).toBe('1. a\n«2. b\n3. c»');
  });

  it('numbers each nesting level separately', () => {
    expect(apply('«a\n  b\n  c\nd»', ordered)).toBe(
      '«1. a\n  1. b\n  2. c\n2. d»'
    );
  });

  it('renumbers the items that follow the converted ones', () => {
    expect(apply('«- a»\n1. b\n2. c', ordered)).toBe('«1. a»\n2. b\n3. c');
  });

  it('converts between list types and keeps the bullet character', () => {
    expect(apply('«* a\n* b»', task)).toBe('«* [ ] a\n* [ ] b»');
    expect(apply('«- [x] a\n- [ ] b»', bullet)).toBe('«- a\n- b»');
    expect(apply('«1. a\n2. b»', bullet)).toBe('«- a\n- b»');
    expect(apply('«- a\n- b»', ordered)).toBe('«1. a\n2. b»');
  });

  it('keeps checked tasks when other lines become tasks', () => {
    expect(apply('«- [x] a\nb»', task)).toBe('«- [x] a\n- [ ] b»');
  });

  it('removes task markers when every line is a task', () => {
    expect(apply('«- [ ] a\n- [x] b»', task)).toBe('«a\nb»');
  });

  it('replaces a heading marker', () => {
    expect(apply('## ti|tle', bullet)).toBe('- ti|tle');
  });

  it('starts a list on an empty line with the caret after the marker', () => {
    expect(apply('|', task)).toBe('- [ ] |');
    expect(apply('|', ordered)).toBe('1. |');
  });
});

describe('toggleBlockquote', () => {
  it('quotes every line, keeping blank lines inside the quote', () => {
    expect(apply('«a\n\nb»', toggleBlockquote)).toBe('«> a\n>\n> b»');
  });

  it('removes one quote level', () => {
    expect(apply('«> a\n>\n> b»', toggleBlockquote)).toBe('«a\n\nb»');
    expect(apply('> > ne|sted', toggleBlockquote)).toBe('> ne|sted');
  });

  it('quotes an empty line with the caret after the marker', () => {
    expect(apply('|', toggleBlockquote)).toBe('> |');
  });
});

describe('toggleCodeBlock', () => {
  it('wraps the selected lines in fences', () => {
    expect(apply('«a\nb»', toggleCodeBlock)).toBe('```\n«a\nb»\n```');
    expect(apply('co|de', toggleCodeBlock)).toBe('```\nco|de\n```');
  });

  it('opens an empty block on an empty line', () => {
    expect(apply('|', toggleCodeBlock)).toBe('```\n|\n```');
  });

  it('unwraps the block around the selection', () => {
    expect(apply('x\n```js\na|b\n```\ny', toggleCodeBlock)).toBe('x\na|b\ny');
    expect(apply('```\n|\n```', toggleCodeBlock)).toBe('|');
  });

  it('round-trips', () => {
    const source = 'intro\n«one\ntwo»\noutro';
    expect(apply(apply(source, toggleCodeBlock), toggleCodeBlock)).toBe(source);
  });
});

describe('indentListItems', () => {
  const indent = (state: EditorState) => indentListItems(state, 1);
  const outdent = (state: EditorState) => indentListItems(state, -1);

  it('nests a bullet under the previous item and back', () => {
    expect(apply('- a\n- b|', indent)).toBe('- a\n  - b|');
    expect(apply('- a\n  - b|', outdent)).toBe('- a\n- b|');
  });

  it('nests ordered items by the parent content offset and renumbers', () => {
    expect(apply('1. a\n2. b|', indent)).toBe('1. a\n   1. b|');
    expect(apply('1. a\n   1. b|', outdent)).toBe('1. a\n2. b|');
  });

  it('leaves non-list lines to the plain indent', () => {
    expect(indentListItems(stateOf('plain|'), 1)).toBeNull();
  });
});

describe('insertions', () => {
  it('inserts a rule as its own paragraph', () => {
    expect(apply('text|', insertHorizontalRule)).toBe('text\n\n---\n|');
    expect(apply('text\n|', insertHorizontalRule)).toBe('text\n\n---\n|');
    expect(apply('a\n\n|\n\nb', insertHorizontalRule)).toBe('a\n\n---\n|\nb');
  });

  it('inserts a table skeleton with the first header selected', () => {
    const result = apply('|', state =>
      insertTable(state, column => `Col ${column}`)
    );
    expect(result).toBe(
      '| «Col 1» | Col 2 | Col 3 |\n| --- | --- | --- |\n|   |   |   |\n|   |   |   |\n'
    );
  });

  it('wraps a selection as a link with the url placeholder selected', () => {
    expect(apply('see «docs» now', state => insertLink(state, 'url'))).toBe(
      'see [docs](«url») now'
    );
  });

  it('turns a selected URL into a link with the caret in the text', () => {
    expect(
      apply('«https://example.com»', state => insertLink(state, 'url'))
    ).toBe('[|](https://example.com)');
  });

  it('selects the url of an existing link', () => {
    expect(
      apply('[do|cs](https://x.y)', state => insertLink(state, 'url'))
    ).toBe('[docs](«https://x.y»)');
  });

  it('inserts an empty link at a caret outside words', () => {
    expect(apply('a | b', state => insertLink(state, 'url'))).toBe('a [|]() b');
  });

  it('inserts wiki-link brackets', () => {
    expect(apply('a |', insertWikilink)).toBe('a [[|]]');
    expect(apply('«Note»', insertWikilink)).toBe('[[Note]]|');
  });
});

describe('parseLine', () => {
  it('reads container prefixes and markers', () => {
    expect(parseLine('> - [x] done')).toMatchObject({
      quoteStart: 0,
      quoteEnd: 2,
      prefixEnd: 2,
      markerEnd: 8,
      list: { kind: 'task' }
    });
    expect(parseLine('   12) item').list).toMatchObject({
      kind: 'ordered',
      number: 12,
      delimiter: ')'
    });
    expect(parseLine('---').list).toBeNull();
    expect(parseLine('**bold**').list).toBeNull();
    expect(parseLine('### h').heading).toBe(3);
  });
});

describe('toggleHighlight', () => {
  const highlight =
    (color?: HighlightColor) =>
    (state: EditorState): FormattingEdit =>
      toggleHighlight(state, color);

  it('wraps a selection, writing no tag for the default color', () => {
    expect(apply('a «word» b', highlight())).toBe('a ==«word»== b');
    expect(apply('a «word» b', highlight('yellow'))).toBe('a ==«word»== b');
    expect(apply('a «word» b', highlight('green'))).toBe(
      'a =={green}«word»== b'
    );
  });

  it('removes a highlight of the same color', () => {
    expect(apply('a ==«word»== b', highlight())).toBe('a «word» b');
    expect(apply('a «=={pink}word==» b', highlight('pink'))).toBe('a «word» b');
    expect(apply('a =={blue}wo|rd== b', highlight('blue'))).toBe('a wo|rd b');
  });

  it('only rewrites the color tag for a different color', () => {
    expect(apply('a ==«word»== b', highlight('purple'))).toBe(
      'a =={purple}«word»== b'
    );
    expect(apply('a =={purple}«word»== b', highlight('blue'))).toBe(
      'a =={blue}«word»== b'
    );
    expect(apply('a =={purple}wo|rd== b', highlight())).toBe('a ==wo|rd== b');
    expect(apply('a =={teal}«word»== b', highlight('orange'))).toBe(
      'a =={orange}«word»== b'
    );
    expect(apply('a ==«word»== b', highlight('gray'))).toBe(
      'a =={gray}«word»== b'
    );
  });

  it('treats an unknown tag as the default color and keeps it', () => {
    expect(apply('=={magenta}te|xt==', highlight('green'))).toBe(
      '=={green}{magenta}te|xt=='
    );
    expect(apply('=={magenta}te|xt==', highlight())).toBe('{magenta}te|xt');
  });

  it('highlights the word at the caret or inserts an empty pair', () => {
    expect(apply('a wo|rd b', highlight())).toBe('a ==wo|rd== b');
    expect(apply('a | b', highlight('pink'))).toBe('a =={pink}|== b');
  });

  it('wraps each line of a multi-line selection', () => {
    expect(apply('«one\n- two»', highlight())).toBe('«==one==\n- ==two==»');
  });

  it('removes the highlight around the selection', () => {
    expect(apply('a =={green}wo|rd== b', removeHighlight)).toBe('a wo|rd b');
    expect(apply('a wo|rd b', removeHighlight)).toBe('a wo|rd b');
  });

  it('reports the highlight color at the selection', () => {
    expect(activeFormats(stateOf('=={blue}«x»==')).highlight).toBe('blue');
    expect(activeFormats(stateOf('==a|b==')).highlight).toBe('yellow');
    expect(activeFormats(stateOf('«plain»')).highlight).toBeNull();
  });
});

describe('toggleTextColor', () => {
  const textColor =
    (color: HighlightColor) =>
    (state: EditorState): FormattingEdit =>
      toggleTextColor(state, color);

  it('wraps only the selection; the rest stays byte for byte', () => {
    expect(apply('*a*  «budget line» ++u++', textColor('red'))).toBe(
      '*a*  =={red:text}«budget line»== ++u++'
    );
  });

  it('recolors with another color and unwraps with the same one', () => {
    expect(apply('=={red:text}«x»==', textColor('blue'))).toBe(
      '=={blue:text}«x»=='
    );
    expect(apply('=={red:text}«x»==', textColor('red'))).toBe('«x»');
    expect(apply('=={red:text}w|ord==', textColor('red'))).toBe('w|ord');
  });

  it('colors the word at the caret or inserts an empty pair', () => {
    expect(apply('a wo|rd b', textColor('teal'))).toBe(
      'a =={teal:text}wo|rd== b'
    );
    expect(apply('a | b', textColor('teal'))).toBe('a =={teal:text}|== b');
  });

  it('replaces a highlight, and a highlight replaces it', () => {
    expect(apply('=={green}«x»==', textColor('red'))).toBe('=={red:text}«x»==');
    expect(apply('==«x»==', textColor('yellow'))).toBe('=={yellow:text}«x»==');
    expect(
      apply('=={red:text}«x»==', state => toggleHighlight(state, 'green'))
    ).toBe('=={green}«x»==');
  });

  it('recolors an unknown text color tag in place', () => {
    expect(apply('=={magenta:text}«x»==', textColor('red'))).toBe(
      '=={red:text}«x»=='
    );
  });

  it('wraps each line of a multi-line selection', () => {
    expect(apply('«one\n- two»', textColor('pink'))).toBe(
      '«=={pink:text}one==\n- =={pink:text}two==»'
    );
  });

  it('removes only the matching kind', () => {
    expect(apply('a =={red:text}wo|rd== b', removeTextColor)).toBe('a wo|rd b');
    expect(apply('a =={green}wo|rd== b', removeTextColor)).toBe(
      'a =={green}wo|rd== b'
    );
    expect(apply('a =={red:text}wo|rd== b', removeHighlight)).toBe(
      'a =={red:text}wo|rd== b'
    );
  });

  it('reports the text color at the selection', () => {
    const colored = activeFormats(stateOf('=={blue:text}«x»=='));
    expect(colored.textColor).toBe('blue');
    expect(colored.highlight).toBeNull();
    expect(activeFormats(stateOf('=={green}«x»==')).textColor).toBeNull();
    expect(activeFormats(stateOf('=={nope:text}«x»==')).textColor).toBeNull();
  });
});

describe('underline', () => {
  it('unwraps a selection that includes the markers or a caret inside', () => {
    expect(apply('a «++word++» b', underline)).toBe('a «word» b');
    expect(apply('a ++wo|rd++ b', underline)).toBe('a wo|rd b');
  });

  it('underlines the word at the caret or inserts an empty pair', () => {
    expect(apply('a wo|rd b', underline)).toBe('a ++wo|rd++ b');
    expect(apply('a | b', underline)).toBe('a ++|++ b');
  });

  it('combines with other inline formats', () => {
    expect(apply('a **«word»** b', underline)).toBe('a **++«word»++** b');
  });

  it('reports the active state for the toolbar', () => {
    expect(activeFormats(stateOf('a ++«word»++ b')).underline).toBe(true);
    expect(activeFormats(stateOf('a ++wo|rd++ b')).underline).toBe(true);
    expect(activeFormats(stateOf('a «word» b')).underline).toBe(false);
    expect(activeFormats(stateOf('C++ and D|++')).underline).toBe(false);
  });
});

describe('activeFormats', () => {
  it('reports inline and block formatting at the selection', () => {
    const formats = activeFormats(stateOf('- **«bold»** text'));
    expect(formats).toMatchObject({
      bold: true,
      italic: false,
      bullet: true,
      heading: 0
    });
    expect(activeFormats(stateOf('## a [link](x|)')).link).toBe(true);
    expect(activeFormats(stateOf('## a [link](x|)')).heading).toBe(2);
  });
});

describe('smart list continuation (lang-markdown)', () => {
  function enter(marked: string): string {
    let state = stateOf(marked);
    const exit = exitEmptyListItem(state);
    if (exit) {
      return show(state.update(exit).state);
    }
    insertNewlineContinueMarkup({
      state,
      dispatch: transaction => {
        state = transaction.state;
      }
    });
    return show(state);
  }

  it('continues bullets, numbers and tasks', () => {
    expect(enter('- a|')).toBe('- a\n- |');
    expect(enter('1. a|')).toBe('1. a\n2. |');
    expect(enter('- [x] a|')).toBe('- [x] a\n- [ ] |');
  });

  it('exits the list on an empty item, one level at a time', () => {
    expect(enter('- a\n- |')).toBe('- a\n|');
    expect(enter('- a\n  - |')).toBe('- a\n- |');
    expect(enter('> - a\n> - |')).toBe('> - a\n> |');
  });
});
