import { useEffect, useImperativeHandle, useRef } from 'react';
import type { Ref } from 'react';
import { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  createMarkdownEditorSetup,
  externalSync,
  linkIndexEffect
} from '../../editor/markdown-editor-setup';
import type {
  LinkResolution,
  LinkTitleIndex
} from '../../model/link-resolution';
import type {
  MarkdownEditorBridge,
  MarkdownEditorSetup
} from '../../editor/markdown-editor-setup';
import { documentReplacement } from '../../editor/live-preview-plan';
import { readStyleNonce } from '../../editor/style-nonce';
import './markdown-editor.css';

export interface TextSelection {
  start: number;
  end: number;
}

/** Imperative surface the workspace uses for focus and image insertion. */
export interface MarkdownEditorHandle {
  focus: () => void;
  getSelection: () => TextSelection;
  /** Replaces the document with `nextValue` as a user edit, caret at `cursor`. */
  applyEdit: (nextValue: string, cursor: number) => void;
}

export interface MarkdownEditorLabels {
  blockedImage: (alt: string) => string;
  brokenImage: (alt: string) => string;
  taskCheckbox: string;
  wikilinkTitle: (target: string, resolution: LinkResolution) => string;
}

export interface MarkdownEditorProps {
  value: string;
  /** `true` renders Markdown inline while typing; `false` edits raw source. */
  isLivePreview: boolean;
  ariaLabel: string;
  placeholder: string;
  labels: MarkdownEditorLabels;
  /** Note titles: styles `[[links]]` and feeds `[[` autocomplete. */
  linkIndex: LinkTitleIndex;
  handleRef?: Ref<MarkdownEditorHandle>;
  /** Maps an image `src` to a loadable URL, or `null` to block it. */
  resolveImageSource: (src: string) => string | null;
  onChange: (value: string) => void;
  onBlur: () => void;
  /** Image files pasted from the clipboard, with the selection they replace. */
  onImageFiles: (files: File[], selection: TextSelection) => void;
  /** Cmd/Ctrl+click on a link. */
  onOpenLink: (href: string) => void;
  /** Click on a `[[wiki-link]]` chip, or Cmd/Ctrl+click on its source. */
  onOpenWikilink: (target: string) => void;
}

function selectionOf(view: EditorView): TextSelection {
  const { from, to } = view.state.selection.main;
  return { start: from, end: to };
}

/**
 * CodeMirror 6 Markdown editor. One engine for both modes: raw source and
 * Obsidian-style live preview differ only by a reconfigured compartment. The
 * document is exactly what the user typed; nothing is normalized.
 */
export function MarkdownEditor(props: MarkdownEditorProps) {
  const {
    value,
    isLivePreview,
    linkIndex,
    ariaLabel,
    placeholder: placeholderText,
    handleRef
  } = props;
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const setupRef = useRef<MarkdownEditorSetup | null>(null);
  const propsRef = useRef(props);
  /** Last document value known to match the parent's `value`. */
  const syncedValueRef = useRef(value);
  const bridgeRef = useRef<MarkdownEditorBridge | null>(null);

  useEffect(() => {
    propsRef.current = props;
  });

  if (bridgeRef.current === null) {
    bridgeRef.current = {
      onChange: nextValue => {
        syncedValueRef.current = nextValue;
        propsRef.current.onChange(nextValue);
      },
      onBlur: () => propsRef.current.onBlur(),
      onImageFiles: files => {
        const view = viewRef.current;
        if (view) {
          propsRef.current.onImageFiles(files, selectionOf(view));
        }
      },
      onOpenLink: href => propsRef.current.onOpenLink(href),
      onOpenWikilink: target => propsRef.current.onOpenWikilink(target),
      wikilinkTitle: (target, resolution) =>
        propsRef.current.labels.wikilinkTitle(target, resolution),
      resolveImageSource: src => propsRef.current.resolveImageSource(src),
      blockedImageLabel: alt => propsRef.current.labels.blockedImage(alt),
      brokenImageLabel: alt => propsRef.current.labels.brokenImage(alt),
      get taskCheckboxLabel() {
        return propsRef.current.labels.taskCheckbox;
      }
    };
  }

  useEffect(() => {
    const host = hostRef.current;
    const bridge = bridgeRef.current;
    if (!host || !bridge) {
      return undefined;
    }
    const setup = createMarkdownEditorSetup({
      doc: propsRef.current.value,
      isLivePreview: propsRef.current.isLivePreview,
      linkIndex: propsRef.current.linkIndex,
      ariaLabel,
      placeholderText,
      styleNonce: readStyleNonce(),
      bridge
    });
    syncedValueRef.current = propsRef.current.value;
    setupRef.current = setup;
    viewRef.current = new EditorView({ state: setup.state, parent: host });
    return () => {
      viewRef.current?.destroy();
      viewRef.current = null;
      setupRef.current = null;
    };
    // The editor lives for the whole mount; later prop changes are synced below.
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || value === syncedValueRef.current) {
      return;
    }
    // External refresh (load, conflict reload, MCP edit): apply the minimal
    // change so the caret stays put, without echoing it back as an edit.
    const change = documentReplacement(view.state.doc.toString(), value);
    syncedValueRef.current = value;
    if (change) {
      view.dispatch({ changes: change, annotations: externalSync.of(true) });
    }
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    const setup = setupRef.current;
    if (view && setup) {
      view.dispatch({
        effects: setup.modeCompartment.reconfigure(
          setup.modeExtension(isLivePreview)
        )
      });
    }
  }, [isLivePreview]);

  useEffect(() => {
    const view = viewRef.current;
    if (view) {
      view.dispatch({ effects: linkIndexEffect(linkIndex) });
    }
  }, [linkIndex]);

  useImperativeHandle(handleRef, () => ({
    focus: () => viewRef.current?.focus(),
    getSelection: () => {
      const view = viewRef.current;
      return view ? selectionOf(view) : { start: 0, end: 0 };
    },
    applyEdit: (nextValue, cursor) => {
      const view = viewRef.current;
      if (!view) {
        return;
      }
      const change = documentReplacement(view.state.doc.toString(), nextValue);
      const anchor = Math.min(cursor, nextValue.length);
      view.dispatch({
        changes: change ?? [],
        selection: EditorSelection.cursor(anchor),
        scrollIntoView: true,
        userEvent: 'input'
      });
      view.focus();
    }
  }));

  return <div ref={hostRef} className="markdown-editor" />;
}
