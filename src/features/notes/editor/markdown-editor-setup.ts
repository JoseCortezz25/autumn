import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab
} from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { syntaxHighlighting, syntaxTree } from '@codemirror/language';
import {
  Annotation,
  Compartment,
  EditorSelection,
  EditorState,
  Prec
} from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { EditorView, keymap, placeholder, tooltips } from '@codemirror/view';
import { editorTooltipSpace } from './tooltip-space';
import { classHighlighter, tagHighlighter, tags } from '@lezer/highlight';
import type { SyntaxNode } from '@lezer/common';
import { autocompletion } from '@codemirror/autocomplete';
import { codeBlockLines } from './code-block-lines';
import { highlightSyntax } from './highlight-syntax';
import { underlineSyntax, underlineTag } from './underline-syntax';
import { resolveCodeLanguage } from './code-languages';
import {
  focusTracking,
  livePreview,
  rawTextHighlight
} from './live-preview-extension';
import type { LivePreviewRuntime } from './live-preview-widgets';
import {
  linkIndexField,
  rawWikilinkHighlight,
  setLinkIndex,
  wikilinkAt,
  wikilinkCompletions
} from './wikilink-extension';
import type { LinkTitleIndex } from '../model/link-resolution';
import { formattingKeymap, slashCompletionSource } from './formatting-commands';
import type { FormattingRuntime } from './formatting-commands';
import {
  FORMATTING_SHORTCUT_IDS,
  formattingShortcutKey,
  isApplePlatform
} from './formatting-shortcuts';
import {
  focusSelectionToolbar,
  selectionToolbar
} from './selection-toolbar-extension';
import type { SelectionToolbarRuntime } from './selection-toolbar-extension';
import { findInNote } from './find-in-note-extension';
import type { FindInNoteRuntime } from './find-in-note-extension';

/**
 * Callbacks and copy the React molecule keeps up to date. The editor reads
 * the latest values at call time, so it never needs to be re-created.
 */
export interface MarkdownEditorBridge
  extends
    LivePreviewRuntime,
    FormattingRuntime,
    SelectionToolbarRuntime,
    FindInNoteRuntime {
  onChange: (value: string) => void;
  onBlur: () => void;
  onImageFiles: (files: File[]) => void;
  onOpenLink: (href: string) => void;
}

/** Effect that swaps the title index (links restyle, autocomplete updates). */
export function linkIndexEffect(index: LinkTitleIndex) {
  return setLinkIndex.of(index);
}

/**
 * Markdown-specific token classes on top of `classHighlighter` (raw-mode
 * styling: heading levels, strike, underline, quotes, rules, code, syntax
 * marks).
 */
const markdownHighlighter = tagHighlighter([
  { tag: tags.heading1, class: 'tok-h1' },
  { tag: tags.heading2, class: 'tok-h2' },
  { tag: tags.heading3, class: 'tok-h3' },
  { tag: tags.strikethrough, class: 'tok-strikethrough' },
  { tag: underlineTag, class: 'tok-underline' },
  { tag: tags.contentSeparator, class: 'tok-hr' },
  { tag: tags.monospace, class: 'tok-monospace' },
  { tag: tags.processingInstruction, class: 'tok-mark' }
]);

/**
 * Code-token classes `classHighlighter` lacks (function names, HTML tags and
 * attributes), so fenced code in other languages can color them apart.
 */
const codeHighlighter = tagHighlighter([
  { tag: tags.function(tags.variableName), class: 'tok-function' },
  { tag: tags.function(tags.propertyName), class: 'tok-function' },
  { tag: tags.tagName, class: 'tok-tagName' },
  { tag: tags.attributeName, class: 'tok-attributeName' }
]);

/** Marks transactions that mirror external state (never echoed as edits). */
export const externalSync = Annotation.define<boolean>();

const LINK_NODES = new Set(['Link', 'Autolink', 'URL']);
/** Code blocks: links in a nested grammar (a ```md block) are not links. */
const CODE_BLOCK_NODES = new Set(['FencedCode', 'CodeBlock']);

function imageFiles(list: FileList | null | undefined): File[] {
  return list
    ? Array.from(list).filter(file => file.type.startsWith('image/'))
    : [];
}

/** `href` of the Markdown link at `pos`, if any. */
export function linkHrefAt(state: EditorState, pos: number): string | null {
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1);
  for (; node; node = node.parent) {
    if (CODE_BLOCK_NODES.has(node.name)) {
      return null;
    }
    if (!LINK_NODES.has(node.name)) {
      continue;
    }
    const url = node.name === 'URL' ? node : node.getChild('URL');
    return url ? state.sliceDoc(url.from, url.to) : null;
  }
  return null;
}

/**
 * Rendered tables are block widgets, which vertical cursor motion skips.
 * Arrowing onto a table line puts the caret inside it, revealing the source.
 */
function enterTable(direction: -1 | 1) {
  return (view: EditorView): boolean => {
    const { state } = view;
    const selection = state.selection.main;
    if (!selection.empty) {
      return false;
    }
    const current = state.doc.lineAt(selection.head);
    const targetNumber = current.number + direction;
    if (targetNumber < 1 || targetNumber > state.doc.lines) {
      return false;
    }
    const target = state.doc.line(targetNumber);
    let node: SyntaxNode | null = syntaxTree(state).resolveInner(
      target.from,
      1
    );
    while (node && node.name !== 'Table') {
      node = node.parent;
    }
    if (!node || (selection.head >= node.from && selection.head <= node.to)) {
      return false;
    }
    view.dispatch({
      selection: EditorSelection.cursor(
        direction < 0 ? target.to : target.from
      ),
      scrollIntoView: true
    });
    return true;
  };
}

const livePreviewKeymap = Prec.high(
  keymap.of([
    { key: 'ArrowUp', run: enterTable(-1) },
    { key: 'ArrowDown', run: enterTable(1) }
  ])
);

function isPlatformModifier(event: MouseEvent): boolean {
  return /Mac|iPhone|iPad/.test(navigator.userAgent)
    ? event.metaKey
    : event.ctrlKey;
}

export interface MarkdownEditorOptions {
  doc: string;
  isLivePreview: boolean;
  ariaLabel: string;
  placeholderText: string;
  /** Note titles for link styling and `[[` autocomplete. */
  linkIndex: LinkTitleIndex;
  /** CSP nonce for CodeMirror's injected base styles (production only). */
  styleNonce: string | null;
  bridge: MarkdownEditorBridge;
}

export interface MarkdownEditorSetup {
  state: EditorState;
  /** Effect payload that switches between raw and live editing. */
  modeExtension: (isLivePreview: boolean) => Extension;
  modeCompartment: Compartment;
}

/**
 * Builds one editor for both modes: raw Markdown and live preview share the
 * same document and engine; only the `modeCompartment` content differs.
 */
export function createMarkdownEditorSetup(
  options: MarkdownEditorOptions
): MarkdownEditorSetup {
  const { bridge } = options;
  const modeCompartment = new Compartment();
  const livePreviewExtension = livePreview(bridge);
  const modeExtension = (isLivePreview: boolean): Extension =>
    isLivePreview
      ? [
          EditorView.editorAttributes.of({ class: 'cm-mode-live' }),
          livePreviewKeymap,
          livePreviewExtension
        ]
      : [
          EditorView.editorAttributes.of({ class: 'cm-mode-raw' }),
          rawWikilinkHighlight,
          rawTextHighlight
        ];

  const extensions: Extension[] = [
    // Keep `\r\n` and lone `\r` as typed: the stored Markdown is never normalized.
    EditorState.lineSeparator.of('\n'),
    history(),
    EditorView.lineWrapping,
    tooltips({ tooltipSpace: editorTooltipSpace }),
    markdown({
      base: markdownLanguage,
      completeHTMLTags: false,
      codeLanguages: resolveCodeLanguage,
      extensions: [highlightSyntax, underlineSyntax]
    }),
    syntaxHighlighting(classHighlighter),
    syntaxHighlighting(markdownHighlighter),
    syntaxHighlighting(codeHighlighter),
    codeBlockLines,
    formattingKeymap(bridge),
    Prec.high(
      keymap.of([
        {
          key: formattingShortcutKey(FORMATTING_SHORTCUT_IDS.focusToolbar),
          run: focusSelectionToolbar
        }
      ])
    ),
    keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
    placeholder(options.placeholderText),
    EditorView.contentAttributes.of({
      'aria-label': options.ariaLabel,
      spellcheck: 'true',
      autocapitalize: 'sentences'
    }),
    focusTracking,
    linkIndexField.init(() => options.linkIndex),
    // One autocompletion config: `[[` note titles and the `/` block menu.
    autocompletion({
      override: [
        wikilinkCompletions,
        slashCompletionSource(bridge, isApplePlatform())
      ],
      icons: false,
      activateOnTyping: true,
      closeOnBlur: true,
      maxRenderedOptions: 50
    }),
    selectionToolbar(bridge),
    // Outside the mode compartment: find stays open across Raw/Live switches.
    findInNote(bridge),
    modeCompartment.of(modeExtension(options.isLivePreview)),
    EditorView.updateListener.of(update => {
      if (!update.docChanged) {
        return;
      }
      const isExternal = update.transactions.some(
        transaction => transaction.annotation(externalSync) === true
      );
      if (!isExternal) {
        bridge.onChange(update.state.doc.toString());
      }
    }),
    EditorView.domEventHandlers({
      paste: event => {
        const files = imageFiles(event.clipboardData?.files);
        if (files.length === 0) {
          return false;
        }
        event.preventDefault();
        bridge.onImageFiles(files);
        return true;
      },
      // Dropped files bubble to the workspace drop zone; never let the editor
      // read them as text.
      drop: event => imageFiles(event.dataTransfer?.files).length > 0,
      blur: () => {
        bridge.onBlur();
        return false;
      },
      mousedown: (event, view) => {
        if (!isPlatformModifier(event) || event.button !== 0) {
          return false;
        }
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
        const wikilink = pos === null ? null : wikilinkAt(view.state, pos);
        if (wikilink) {
          event.preventDefault();
          bridge.onOpenWikilink(wikilink.target);
          return true;
        }
        const href = pos === null ? null : linkHrefAt(view.state, pos);
        if (!href) {
          return false;
        }
        event.preventDefault();
        bridge.onOpenLink(href);
        return true;
      }
    })
  ];
  if (options.styleNonce) {
    extensions.push(EditorView.cspNonce.of(options.styleNonce));
  }

  return {
    state: EditorState.create({ doc: options.doc, extensions }),
    modeExtension,
    modeCompartment
  };
}
