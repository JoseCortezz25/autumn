import { describe, expect, it } from 'vitest';
import {
  ensureSyntaxTree,
  highlightingFor,
  syntaxTree
} from '@codemirror/language';
import { highlightTree } from '@lezer/highlight';
import { createMarkdownEditorSetup } from './markdown-editor-setup';
import { resolveCodeLanguage } from './code-languages';

/**
 * Every token class a fenced block emits must have a colour rule in the
 * editor stylesheet, or that token silently renders as plain text.
 */
const SAMPLES: Record<string, string> = {
  ts: 'class A { m() { return this.x ?? null; } }\nconst r = /a\\d+/g; const s = "\\n";',
  python: 'class A:\n    def m(self):\n        return None  # c\n',
  css: 'a#id { color: #fff; width: 10px; }',
  html: '<a href="x">t</a>',
  rust: "fn f<'a>(x: &'a str) -> bool { true }",
  bash: 'export A=1\necho $A',
  json: '{"a": null, "b": -1.5e3}',
  go: 'var x = nil',
  java: 'boolean b = true; String s = null;',
  sql: 'SELECT id FROM notes WHERE x = 1;',
  yaml: 'key: value\nlist:\n  - 1'
};

/** Fence markup (CodeInfo, CodeMark) is styled by the live-preview plan, not by code colours. */
const FENCE_MARKUP_CLASSES = new Set(['tok-labelName', 'tok-mark']);

/**
 * The editor stylesheet as text. Read through a variable module name so the
 * type-checked sources need no Node typings; vitest runs in Node.
 */
async function readEditorStyles(): Promise<string> {
  const nodeFs = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ nodeFs)) as {
    readFileSync: (file: URL, encoding: 'utf8') => string;
  };
  return readFileSync(
    new URL('../ui/molecules/markdown-editor.css', import.meta.url),
    'utf8'
  );
}

async function emittedClasses(
  info: string,
  code: string
): Promise<Set<string>> {
  const doc = '```' + info + '\n' + code + '\n```\n';
  await resolveCodeLanguage(info)?.load();
  const { state } = createMarkdownEditorSetup({
    doc,
    isLivePreview: true,
    ariaLabel: '',
    placeholderText: '',
    linkIndex: new Map() as never,
    styleNonce: null,
    bridge: {} as never
  });
  const tree =
    ensureSyntaxTree(state, state.doc.length, 5000) ?? syntaxTree(state);
  const classes = new Set<string>();
  highlightTree(
    tree,
    { style: tags => highlightingFor(state, tags) },
    (_from, _to, className) => {
      for (const name of className.split(' ')) {
        classes.add(name);
      }
    }
  );
  return classes;
}

describe('fenced code token styles', () => {
  it('styles every token class emitted for the common languages', async () => {
    const stylesheet = await readEditorStyles();
    const unstyled: string[] = [];
    for (const [info, code] of Object.entries(SAMPLES)) {
      for (const name of await emittedClasses(info, code)) {
        if (FENCE_MARKUP_CLASSES.has(name)) {
          continue;
        }
        const selector = new RegExp(`\\.${name}\\b`);
        if (!selector.test(stylesheet)) {
          unstyled.push(`${info}: ${name}`);
        }
      }
    }
    expect(unstyled).toEqual([]);
  });
});
