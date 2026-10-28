import { autocompletion } from '@codemirror/autocomplete';
import type {
  Completion,
  CompletionContext,
  CompletionResult
} from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import { StateEffect, StateField } from '@codemirror/state';
import type { EditorState, Extension, Range } from '@codemirror/state';
import { Decoration, EditorView } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import { EMPTY_LINK_TITLE_INDEX } from '../model/link-resolution';
import type { LinkTitleIndex } from '../model/link-resolution';
import { rankTitleCompletions } from '../model/link-completion';
import { extractLinks } from '../model/wikilink';
import type { WikiLink } from '../model/wikilink';
import { LIVE_PREVIEW_CLASSES, wikilinkClassName } from './live-preview-plan';

/** Replaces the title index used to style links and to autocomplete `[[`. */
export const setLinkIndex = StateEffect.define<LinkTitleIndex>();

export const linkIndexField = StateField.define<LinkTitleIndex>({
  create: () => EMPTY_LINK_TITLE_INDEX,
  update: (value, transaction) => {
    for (const effect of transaction.effects) {
      if (effect.is(setLinkIndex)) {
        return effect.value;
      }
    }
    return value;
  }
});

/** The wiki-link covering `pos` (code is never a link). */
export function wikilinkAt(state: EditorState, pos: number): WikiLink | null {
  return (
    extractLinks(state.doc.toString()).find(
      link => pos >= link.from && pos <= link.to
    ) ?? null
  );
}

function buildRawMarks(state: EditorState): DecorationSet {
  const index = state.field(linkIndexField, false) ?? EMPTY_LINK_TITLE_INDEX;
  const ranges: Range<Decoration>[] = [];
  const syntaxMark = Decoration.mark({ class: LIVE_PREVIEW_CLASSES.syntax });
  for (const link of extractLinks(state.doc.toString())) {
    const resolution = index.resolve(link.target);
    ranges.push(
      syntaxMark.range(link.from, link.from + 2),
      Decoration.mark({
        class: wikilinkClassName(resolution.state)
      }).range(link.targetFrom, link.targetTo),
      syntaxMark.range(link.targetTo, link.to)
    );
  }
  return Decoration.set(ranges, true);
}

/** Raw mode: highlights `[[...]]` by resolution state. */
export const rawWikilinkHighlight: Extension = StateField.define<DecorationSet>(
  {
    create: buildRawMarks,
    update: (value, transaction) =>
      transaction.docChanged ||
      transaction.effects.some(effect => effect.is(setLinkIndex))
        ? buildRawMarks(transaction.state)
        : value,
    provide: field => EditorView.decorations.from(field)
  }
);

const CODE_NODES = new Set([
  'InlineCode',
  'CodeText',
  'FencedCode',
  'CodeBlock'
]);

function isInCode(state: EditorState, pos: number): boolean {
  for (
    let node: ReturnType<typeof syntaxTree>['topNode'] | null = syntaxTree(
      state
    ).resolveInner(pos, -1);
    node;
    node = node.parent
  ) {
    if (CODE_NODES.has(node.name)) {
      return true;
    }
  }
  return false;
}

/** Inserts `Title]]`, swallowing a `]]` that already follows the caret. */
function applyTitle(title: string) {
  return (
    view: EditorView,
    _completion: Completion,
    from: number,
    to: number
  ) => {
    const end = view.state.sliceDoc(to, to + 2) === ']]' ? to + 2 : to;
    const insert = `${title}]]`;
    view.dispatch({
      changes: { from, to: end, insert },
      selection: { anchor: from + insert.length },
      userEvent: 'input.complete'
    });
  };
}

function wikilinkCompletions(
  context: CompletionContext
): CompletionResult | null {
  const match = context.matchBefore(/\[\[[^[\]|\n]*$/);
  if (!match || isInCode(context.state, match.from)) {
    return null;
  }
  const index = context.state.field(linkIndexField, false);
  if (!index) {
    return null;
  }
  const query = match.text.slice(2);
  const titles = rankTitleCompletions(
    index.titles,
    query,
    entry => entry.title
  );
  return {
    from: match.from + 2,
    to: context.pos,
    filter: false,
    options: titles.map(entry => ({
      label: entry.title,
      type: 'text',
      apply: applyTitle(entry.title)
    }))
  };
}

/** `[[` opens a keyboard-navigable list of note titles (both modes). */
export const wikilinkAutocomplete: Extension = autocompletion({
  override: [wikilinkCompletions],
  icons: false,
  activateOnTyping: true,
  closeOnBlur: true,
  maxRenderedOptions: 50
});
