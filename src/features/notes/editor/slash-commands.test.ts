import { describe, expect, it } from 'vitest';
import { EditorSelection, EditorState } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import {
  SLASH_COMMANDS,
  SLASH_COMMAND_IDS,
  applySlashCommand,
  slashQueryAt
} from './slash-commands';
import type { SlashCommandId } from './slash-commands';

function stateAt(marked: string): EditorState {
  const caret = marked.indexOf('|');
  return EditorState.create({
    doc: marked.slice(0, caret) + marked.slice(caret + 1),
    selection: EditorSelection.cursor(caret),
    extensions: [markdown({ base: markdownLanguage })]
  });
}

function run(marked: string, id: SlashCommandId): string {
  const state = stateAt(marked);
  const query = slashQueryAt(state, state.selection.main.head);
  if (!query) {
    throw new Error('no slash query');
  }
  const edit = applySlashCommand(state, query, id, {
    tableHeader: column => `H${column}`,
    calloutPlaceholder: 'Body'
  });
  const next = state.update(edit).state;
  const head = next.selection.main.head;
  const doc = next.doc.toString();
  return `${doc.slice(0, head)}|${doc.slice(head)}`;
}

describe('slashQueryAt', () => {
  it('finds a slash query alone on its line', () => {
    expect(slashQueryAt(stateAt('a\n/hea|'), 6)).toEqual({
      from: 2,
      to: 6,
      query: 'hea'
    });
    expect(slashQueryAt(stateAt('  /|'), 3)?.query).toBe('');
  });

  it('ignores slashes after text, before text, and inside code', () => {
    expect(slashQueryAt(stateAt('path a/b|'), 8)).toBeNull();
    expect(slashQueryAt(stateAt('/x| more'), 2)).toBeNull();
    expect(slashQueryAt(stateAt('```\n/x|\n```'), 6)).toBeNull();
  });
});

describe('applySlashCommand', () => {
  it('replaces the query with a block marker', () => {
    expect(run('intro\n/h1|', SLASH_COMMAND_IDS.heading1)).toBe('intro\n# |');
    expect(run('/hea|', SLASH_COMMAND_IDS.heading3)).toBe('### |');
    expect(run('/b|', SLASH_COMMAND_IDS.bulletList)).toBe('- |');
    expect(run('1. a\n/n|', SLASH_COMMAND_IDS.orderedList)).toBe('1. a\n2. |');
    expect(run('/t|', SLASH_COMMAND_IDS.taskList)).toBe('- [ ] |');
    expect(run('/q|', SLASH_COMMAND_IDS.quote)).toBe('> |');
    expect(run('intro\n/c|', SLASH_COMMAND_IDS.callout)).toBe(
      'intro\n\n> [!callout gray info]\n> Body|\n'
    );
  });

  it('inserts blocks in place of the query line', () => {
    expect(run('/code|', SLASH_COMMAND_IDS.codeBlock)).toBe('```\n|\n```');
    expect(run('text\n/div|', SLASH_COMMAND_IDS.divider)).toBe(
      'text\n\n---\n|'
    );
    expect(run('/table|', SLASH_COMMAND_IDS.table)).toBe(
      '| H1| | H2 | H3 |\n| --- | --- | --- |\n|   |   |   |\n|   |   |   |\n'
    );
    expect(run('/link|', SLASH_COMMAND_IDS.wikilink)).toBe('[[|]]');
    expect(run('# A\n/toc|', SLASH_COMMAND_IDS.tableOfContents)).toBe(
      '# A\n\n[TOC]\n|'
    );
  });

  it('only removes the query for the image picker', () => {
    expect(run('a\n/img|', SLASH_COMMAND_IDS.image)).toBe('a\n|');
  });

  it('is a single change, so one undo restores the slash text', () => {
    const state = stateAt('/h|');
    const edit = applySlashCommand(
      state,
      { from: 0, to: 2 },
      SLASH_COMMAND_IDS.heading2,
      { tableHeader: String, calloutPlaceholder: 'Body' }
    );
    const next = state.update(edit).state;
    expect(edit.changes.invert(state.doc).apply(next.doc).toString()).toBe(
      '/h'
    );
  });

  it('lists every command once', () => {
    expect(new Set(SLASH_COMMANDS).size).toBe(
      Object.keys(SLASH_COMMAND_IDS).length
    );
  });
});
