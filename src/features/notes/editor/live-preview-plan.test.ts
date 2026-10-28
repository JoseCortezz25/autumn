import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import {
  IMAGE_PLACEMENTS,
  documentReplacement,
  planLivePreview,
  taskToggleChange
} from './live-preview-plan';
import type { LivePreviewItem, SelectionSpan } from './live-preview-plan';
import { buildLinkTitleIndex } from '../model/link-resolution';

function stateOf(doc: string): EditorState {
  return EditorState.create({
    doc,
    extensions: [
      EditorState.lineSeparator.of('\n'),
      markdown({ base: markdownLanguage })
    ]
  });
}

function plan(doc: string, selection: SelectionSpan[] = []) {
  const state = stateOf(doc);
  return { state, items: planLivePreview(state, selection) };
}

function hiddenText(state: EditorState, items: LivePreviewItem[]): string[] {
  return items
    .filter(item => item.kind === 'hide')
    .map(item => state.sliceDoc(item.from, item.to));
}

const IMAGE_ID = '3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f';

describe('planLivePreview: hidden markup', () => {
  const doc = '# Title\n\nSome **bold** and _em_ and ~~old~~ and `code`.';

  it('hides heading, emphasis, strike and code marks when unfocused', () => {
    const { state, items } = plan(doc);
    expect(hiddenText(state, items)).toEqual([
      '# ',
      '**',
      '**',
      '_',
      '_',
      '~~',
      '~~',
      '`',
      '`'
    ]);
    expect(items).toContainEqual({
      kind: 'line',
      from: 0,
      className: 'cm-lp-heading cm-lp-h1'
    });
  });

  it('reveals only the lines touched by the selection', () => {
    const { state, items } = plan(doc, [{ from: 2, to: 2 }]);
    // Heading line is revealed (marks muted), the paragraph stays rendered.
    expect(hiddenText(state, items)).toEqual([
      '**',
      '**',
      '_',
      '_',
      '~~',
      '~~',
      '`',
      '`'
    ]);
    const paragraphCursor = doc.indexOf('bold');
    const revealedBody = plan(doc, [
      { from: paragraphCursor, to: paragraphCursor }
    ]);
    expect(hiddenText(revealedBody.state, revealedBody.items)).toEqual(['# ']);
  });

  it('hides link syntax and keeps the href on the styled text', () => {
    const { state, items } = plan('See [docs](https://example.com) now');
    expect(hiddenText(state, items)).toEqual(['[', '](https://example.com)']);
    expect(items).toContainEqual(
      expect.objectContaining({
        kind: 'mark',
        className: 'cm-lp-link',
        href: 'https://example.com'
      })
    );
  });

  it('hides blockquote marks', () => {
    const { state, items } = plan('> quoted');
    expect(hiddenText(state, items)).toEqual(['> ']);
  });
});

describe('planLivePreview: widgets', () => {
  it('replaces an image-only line and shows it under the line while editing', () => {
    const doc = `Intro\n![a cat](notacion-image://${IMAGE_ID})\nEnd`;
    const lineFrom = doc.indexOf('![');
    const lineTo = doc.indexOf('\nEnd');
    const unfocused = plan(doc).items.find(item => item.kind === 'image');
    expect(unfocused).toEqual({
      kind: 'image',
      from: lineFrom,
      to: lineTo,
      src: `notacion-image://${IMAGE_ID}`,
      alt: 'a cat',
      placement: IMAGE_PLACEMENTS.replaceLine
    });
    const editing = plan(doc, [{ from: lineFrom + 1, to: lineFrom + 1 }]);
    expect(editing.items.find(item => item.kind === 'image')).toMatchObject({
      from: lineTo,
      to: lineTo,
      placement: IMAGE_PLACEMENTS.afterLine
    });
  });

  it('renders task checkboxes unless the selection touches the marker', () => {
    const doc = '- [ ] open\n- [x] done';
    const { items } = plan(doc, [{ from: 9, to: 9 }]);
    expect(items.filter(item => item.kind === 'task')).toEqual([
      { kind: 'task', from: 0, to: 6, isChecked: false },
      { kind: 'task', from: 11, to: 17, isChecked: true }
    ]);
    const onMarker = plan(doc, [{ from: 3, to: 3 }]).items;
    expect(onMarker.filter(item => item.kind === 'task')).toHaveLength(1);
  });

  it('renders bullets, rules and tables outside the selection', () => {
    const doc = '- one\n\n---\n\n| A | B |\n| :-- | --: |\n| 1 | 2 |';
    const { items } = plan(doc);
    expect(items.some(item => item.kind === 'bullet')).toBe(true);
    expect(items.some(item => item.kind === 'rule')).toBe(true);
    expect(items.find(item => item.kind === 'table')).toMatchObject({
      table: {
        header: ['A', 'B'],
        rows: [['1', '2']],
        alignments: ['left', 'right']
      }
    });
    const tableCursor = doc.indexOf('| 1');
    const editing = plan(doc, [{ from: tableCursor, to: tableCursor }]).items;
    expect(editing.some(item => item.kind === 'table')).toBe(false);
  });

  it('never renders raw HTML', () => {
    const { items } = plan('<script>alert(1)</script>\n\n<b>x</b>');
    expect(items).toEqual([]);
  });
});

describe('taskToggleChange', () => {
  it('flips only the marker character', () => {
    expect(taskToggleChange('- [ ] milk', 10)).toEqual({
      from: 13,
      to: 14,
      insert: 'x'
    });
    expect(taskToggleChange('  1. [X] done', 0)).toEqual({
      from: 6,
      to: 7,
      insert: ' '
    });
    expect(taskToggleChange('> * [x] quoted', 0)).toEqual({
      from: 5,
      to: 6,
      insert: ' '
    });
  });

  it('ignores lines that are not tasks', () => {
    expect(taskToggleChange('- plain', 0)).toBeNull();
    expect(taskToggleChange('[ ] not a list', 0)).toBeNull();
  });
});

describe('documentReplacement', () => {
  it('returns the minimal middle replacement', () => {
    expect(documentReplacement('hello world', 'hello brave world')).toEqual({
      from: 6,
      to: 6,
      insert: 'brave '
    });
    expect(documentReplacement('abc', 'abc')).toBeNull();
    expect(documentReplacement('aaa', 'aa')).toEqual({
      from: 2,
      to: 3,
      insert: ''
    });
  });

  it('keeps the stored text byte-identical, including CRLF', () => {
    const state = stateOf('a\r\nb');
    expect(state.doc.toString()).toBe('a\r\nb');
    const change = documentReplacement('a\r\nb', 'a\r\nbc');
    expect(change).toEqual({ from: 4, to: 4, insert: 'c' });
  });
});

describe('planLivePreview: wiki-links', () => {
  const index = buildLinkTitleIndex([
    { id: 'n1', title: 'Alpha', createdAt: 1 },
    { id: 'n2', title: 'Twin', createdAt: 2 },
    { id: 'n3', title: 'twin', createdAt: 3 }
  ]);
  const doc =
    'See [[Alpha|the first]], [[Twin]] and [[Ghost]].\n`[[Alpha]]`\n\n| a |\n| - |\n| [[Alpha]] |';

  function wikilinks(items: LivePreviewItem[]) {
    return items.flatMap(item =>
      item.kind === 'wikilink'
        ? [[item.label, item.target, item.resolution.state] as const]
        : []
    );
  }

  it('renders chips labelled by alias, with resolution state', () => {
    const state = stateOf(doc);
    const items = planLivePreview(state, [], index.resolve);
    expect(wikilinks(items)).toEqual([
      ['the first', 'Alpha', 'resolved'],
      ['Twin', 'Twin', 'ambiguous'],
      ['Ghost', 'Ghost', 'unresolved']
    ]);
  });

  it('skips code and links inside rendered tables', () => {
    const state = stateOf(doc);
    const items = planLivePreview(state, [], index.resolve);
    const chips = items.filter(item => item.kind === 'wikilink');
    expect(chips.every(item => item.from < doc.indexOf('`'))).toBe(true);
  });

  it('reveals only the link under the selection, as styled source', () => {
    const state = stateOf(doc);
    const caret = doc.indexOf('Twin') + 1;
    const items = planLivePreview(
      state,
      [{ from: caret, to: caret }],
      index.resolve
    );
    expect(wikilinks(items).map(([label]) => label)).toEqual([
      'the first',
      'Ghost'
    ]);
    const linkFrom = doc.indexOf('[[Twin');
    const linkTo = linkFrom + '[[Twin]]'.length;
    const marks = items.flatMap(item =>
      item.kind === 'mark' && item.from >= linkFrom && item.to <= linkTo
        ? [item]
        : []
    );
    expect(
      marks
        .slice(0, 3)
        .map(item => [state.sliceDoc(item.from, item.to), item.className])
    ).toEqual([
      ['[[', 'cm-lp-syntax'],
      ['Twin', 'cm-wikilink cm-wikilink--ambiguous'],
      [']]', 'cm-lp-syntax']
    ]);
  });

  it('defaults to unresolved without a title index', () => {
    const { items } = plan('[[Alpha]]');
    expect(wikilinks(items)).toEqual([['Alpha', 'Alpha', 'unresolved']]);
  });
});

describe('planLivePreview: reveal without reflow', () => {
  function marks(items: LivePreviewItem[], className: string) {
    return items.filter(
      item => item.kind === 'mark' && item.className.includes(className)
    );
  }

  it('hangs a revealed heading marker (with its space) into the margin', () => {
    const { state, items } = plan('## Title', [{ from: 4, to: 4 }]);
    const [mark] = marks(items, 'cm-lp-heading-mark');
    expect(mark && state.sliceDoc(mark.from, 'to' in mark ? mark.to : 0)).toBe(
      '## '
    );
  });

  it('gives bullets and their revealed source the same span', () => {
    const rendered = plan('- item').items.find(item => item.kind === 'bullet');
    expect(rendered).toMatchObject({ from: 0, to: 2 });
    const revealed = marks(
      plan('- item', [{ from: 1, to: 1 }]).items,
      'cm-lp-bullet-source'
    );
    expect(revealed).toEqual([expect.objectContaining({ from: 0, to: 2 })]);
  });

  it('marks nested indentation per ancestor level and sets the hanging indent', () => {
    const doc = '- a\n  - b\n    1. c';
    const { items } = plan(doc);
    const indents = marks(items, 'cm-lp-list-indent').map(item => [
      item.from,
      'to' in item ? item.to : 0
    ]);
    const third = doc.indexOf('    1.');
    expect(indents).toEqual([
      [4, 6],
      [third, third + 2],
      [third + 2, third + 4]
    ]);
    const lineClasses = items
      .filter(item => item.kind === 'line')
      .map(item => ('className' in item ? item.className : ''));
    expect(lineClasses).toEqual([
      'cm-lp-list-line cm-lp-hang-2',
      'cm-lp-list-line cm-lp-hang-4',
      'cm-lp-list-line cm-lp-hang-7'
    ]);
  });

  it('keeps the code language visible as a label', () => {
    const { items } = plan('```ts\nx\n```');
    expect(marks(items, 'cm-lp-code-lang')).toHaveLength(1);
  });
});
