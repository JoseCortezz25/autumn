import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { ChangeEvent, Ref } from 'react';
import { createPortal } from 'react-dom';
import { EditorSelection, Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import type { IconName } from '@/shared/ui/atoms/icon';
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
import type { CodeBlockLabels } from '../../editor/live-preview-widgets';
import { buildDatabaseBlock, mountDatabaseBlock } from '@/features/databases';
import { mountCalloutHeader } from '../mount-callout-header';
import type { CalloutHeaderLabels } from './callout-header';
import { readStyleNonce } from '../../editor/style-nonce';
import {
  FORMATTING_ACTIONS,
  formattingCommand,
  highlightCommand,
  removeHighlightCommand
} from '../../editor/formatting-commands';
import {
  HIGHLIGHT_COLOR_ORDER,
  isHighlightColor
} from '../../editor/highlight-syntax';
import type { HighlightColor } from '../../editor/highlight-syntax';
import type { FormattingAction } from '../../editor/formatting-commands';
import {
  ariaShortcutKey,
  formatShortcutKey,
  formattingShortcutKey,
  isApplePlatform
} from '../../editor/formatting-shortcuts';
import type { FormattingShortcutId } from '../../editor/formatting-shortcuts';
import type { FormatState } from '../../editor/formatting-transforms';
import type { SlashCommandId } from '../../editor/slash-commands';
import type { ImageSizeChoice } from '../../editor/image-size';
import { setToolbarFocus } from '../../editor/selection-toolbar-extension';
import {
  closeFindPanel,
  goToMatch,
  openFindPanel,
  updateFindQuery
} from '../../editor/find-in-note-extension';
import type { FindSummary } from '../../editor/find-in-note-extension';
import { FIND_DIRECTIONS } from '../../editor/find-navigation';
import type { FindDirection } from '../../editor/find-navigation';
import { SelectionToolbar } from './selection-toolbar';
import { FindBar } from './find-bar';
import type { FindBarLabels } from './find-bar';
import type {
  SelectionToolbarButton,
  SelectionToolbarMenu
} from './selection-toolbar';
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
  /**
   * Opens find in this note and focuses its field (refocuses and selects the
   * field when it is already open). `false` when the editor is not mounted.
   */
  openFind: () => boolean;
}

/** Toolbar actions; each also has a formatting shortcut of the same id. */
type ToolbarAction = FormattingAction & FormattingShortcutId;

export interface MarkdownEditorFormattingLabels {
  toolbarLabel: string;
  withShortcut: (label: string, shortcut: string) => string;
  actions: Record<ToolbarAction, string>;
  highlightColors: {
    label: string;
    colors: Record<HighlightColor, string>;
    remove: string;
    back: string;
  };
  slashCommands: Record<SlashCommandId, string>;
  tableHeader: (column: number) => string;
  linkUrlPlaceholder: string;
}

export interface MarkdownEditorLabels {
  codeBlock: CodeBlockLabels;
  blockedImage: (alt: string) => string;
  brokenImage: (alt: string) => string;
  taskCheckbox: string;
  tocTitle: string;
  tocEmpty: string;
  imageResize: string;
  imageOpen: (alt: string) => string;
  imageOptions: string;
  imageCopy: { copy: string; copied: string; failed: string };
  imageWidth: (width: number) => string;
  imageSize: {
    toolbar: string;
    choices: Record<ImageSizeChoice, string>;
    titles: Record<ImageSizeChoice, string>;
  };
  callout: CalloutHeaderLabels & { placeholder: string };
  wikilinkTitle: (target: string, resolution: LinkResolution) => string;
  formatting: MarkdownEditorFormattingLabels;
  find: FindBarLabels;
}

interface ToolbarButtonSpec {
  action: ToolbarAction;
  icon: IconName;
  isActive: (formats: FormatState) => boolean;
  /** Opens the highlight color swatches instead of acting directly. */
  hasColorMenu?: boolean;
}

/** Toolbar ids of the highlight menu choices. */
const HIGHLIGHT_OPTION_PREFIX = 'highlight-color:';
const HIGHLIGHT_REMOVE_ID = 'highlight-remove';

function highlightMenu(
  labels: MarkdownEditorFormattingLabels['highlightColors'],
  active: HighlightColor | null
): SelectionToolbarMenu {
  const swatches = HIGHLIGHT_COLOR_ORDER.map(color => ({
    id: `${HIGHLIGHT_OPTION_PREFIX}${color}`,
    label: labels.colors[color],
    isActive: active === color,
    swatch: color
  }));
  return {
    label: labels.label,
    backLabel: labels.back,
    options: active
      ? [
          ...swatches,
          {
            id: HIGHLIGHT_REMOVE_ID,
            label: labels.remove,
            isActive: false,
            icon: 'close'
          }
        ]
      : swatches
  };
}

const TOOLBAR_LAYOUT: ReadonlyArray<ReadonlyArray<ToolbarButtonSpec>> = [
  [
    { action: FORMATTING_ACTIONS.bold, icon: 'bold', isActive: f => f.bold },
    {
      action: FORMATTING_ACTIONS.italic,
      icon: 'italic',
      isActive: f => f.italic
    },
    {
      action: FORMATTING_ACTIONS.strike,
      icon: 'strikethrough',
      isActive: f => f.strike
    },
    {
      action: FORMATTING_ACTIONS.underline,
      icon: 'underline',
      isActive: f => f.underline
    },
    { action: FORMATTING_ACTIONS.code, icon: 'code', isActive: f => f.code },
    {
      action: FORMATTING_ACTIONS.highlight,
      icon: 'highlighter',
      isActive: f => f.highlight !== null,
      hasColorMenu: true
    },
    { action: FORMATTING_ACTIONS.link, icon: 'link', isActive: f => f.link }
  ],
  [
    {
      action: FORMATTING_ACTIONS.heading1,
      icon: 'heading1',
      isActive: f => f.heading === 1
    },
    {
      action: FORMATTING_ACTIONS.heading2,
      icon: 'heading2',
      isActive: f => f.heading === 2
    },
    {
      action: FORMATTING_ACTIONS.heading3,
      icon: 'heading3',
      isActive: f => f.heading === 3
    }
  ],
  [
    { action: FORMATTING_ACTIONS.quote, icon: 'quote', isActive: f => f.quote },
    {
      action: FORMATTING_ACTIONS.bulletList,
      icon: 'listBullet',
      isActive: f => f.bullet
    },
    {
      action: FORMATTING_ACTIONS.taskList,
      icon: 'listTask',
      isActive: f => f.task
    }
  ]
];

const TOOLBAR_ACTIONS: ReadonlySet<string> = new Set(
  TOOLBAR_LAYOUT.flat().map(spec => spec.action)
);

function isToolbarAction(id: string): id is ToolbarAction {
  return TOOLBAR_ACTIONS.has(id);
}

const IMAGE_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp';

interface ToolbarState {
  host: HTMLElement;
  formats: FormatState;
}

interface FindPanelState {
  host: HTMLElement;
  summary: FindSummary;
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
  /** Opens a note (from an embedded database row). */
  onOpenNote: (noteId: string) => void;
  /** Creates the database a `/database` command inserts; rejects when it cannot. */
  onCreateDatabase: () => Promise<string>;
  /** Click on a `[[wiki-link]]` chip, or Cmd/Ctrl+click on its source. */
  onOpenWikilink: (target: string) => void;
  /** Click (or Enter) on a rendered image; `src` is already resolved. */
  onOpenImage?: (src: string, alt: string) => void;
  /**
   * Copies the image behind a `src` (as written in the note). Called
   * synchronously from the click, so the clipboard keeps the user gesture.
   */
  onCopyImage?: (src: string) => Promise<void>;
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
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [toolbar, setToolbar] = useState<ToolbarState | null>(null);
  const [findPanel, setFindPanel] = useState<FindPanelState | null>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  /** Find was opened before its field rendered: focus it once it mounts. */
  const isFindFocusPendingRef = useRef(false);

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
      onOpenImage: (src, alt) => propsRef.current.onOpenImage?.(src, alt),
      imageOpenLabel: alt => propsRef.current.labels.imageOpen(alt),
      get imageOptionsLabel() {
        return propsRef.current.labels.imageOptions;
      },
      onCopyImage: src =>
        propsRef.current.onCopyImage?.(src) ??
        Promise.reject(new Error('Copying images is unavailable.')),
      get imageCopyLabels() {
        return propsRef.current.labels.imageCopy;
      },
      get codeBlock() {
        return propsRef.current.labels.codeBlock;
      },
      get taskCheckboxLabel() {
        return propsRef.current.labels.taskCheckbox;
      },
      get tocTitle() {
        return propsRef.current.labels.tocTitle;
      },
      get tocEmptyLabel() {
        return propsRef.current.labels.tocEmpty;
      },
      get imageResizeLabel() {
        return propsRef.current.labels.imageResize;
      },
      imageWidthLabel: width => propsRef.current.labels.imageWidth(width),
      get imageSizeToolbarLabel() {
        return propsRef.current.labels.imageSize.toolbar;
      },
      imageSizeChoiceLabel: choice =>
        propsRef.current.labels.imageSize.choices[choice],
      imageSizeChoiceTitle: choice =>
        propsRef.current.labels.imageSize.titles[choice],
      get formattingLabels() {
        const labels = propsRef.current.labels.formatting;
        return {
          tableHeader: labels.tableHeader,
          linkUrlPlaceholder: labels.linkUrlPlaceholder,
          calloutPlaceholder: propsRef.current.labels.callout.placeholder,
          slashCommands: labels.slashCommands
        };
      },
      onRequestImage: () => fileInputRef.current?.click(),
      mountCalloutHeader: (host, options) =>
        mountCalloutHeader(host, {
          ...options,
          labels: propsRef.current.labels.callout
        }),
      mountDatabaseBlock: (host, databaseId) =>
        mountDatabaseBlock(host, databaseId, {
          onOpenNote: noteId => propsRef.current.onOpenNote(noteId)
        }),
      onRequestDatabase: () => {
        propsRef.current
          .onCreateDatabase()
          .then(databaseId => {
            const view = viewRef.current;
            if (!view) {
              return;
            }
            // The `/query` line was just emptied: the block takes its place.
            const { from } = view.state.doc.lineAt(
              view.state.selection.main.head
            );
            const block = `${buildDatabaseBlock(databaseId)}\n`;
            view.dispatch({
              changes: { from, insert: block },
              selection: EditorSelection.cursor(from + block.length),
              scrollIntoView: true,
              userEvent: 'input'
            });
          })
          // The workspace reports the failure; nothing is inserted.
          .catch(() => undefined);
      },
      onSelectionToolbarChange: ({ host, formats }) => {
        setToolbar(current => {
          if (formats) {
            return { host, formats };
          }
          // A replaced toolbar may report its removal after the new one mounted.
          return current?.host === host ? null : current;
        });
      },
      onFindPanelChange: ({ host, summary }) => {
        setFindPanel(current => {
          if (summary) {
            return { host, summary };
          }
          return current?.host === host ? null : current;
        });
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
    // External refresh (conflict reload, MCP edit, "Reload notes"): replace
    // only the changed span, so the selection maps through it (clamped to the
    // new length) and the text above it, hence the scroll position, stays put.
    // `externalSync` keeps it from being echoed back as an edit (no autosave)
    // and it stays out of the undo history: Cmd+Z never reverts an agent edit.
    const change = documentReplacement(view.state.doc.toString(), value);
    syncedValueRef.current = value;
    if (change) {
      view.dispatch({
        changes: change,
        annotations: [externalSync.of(true), Transaction.addToHistory.of(false)]
      });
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

  // The find field mounts a render after the panel opens; focus it then.
  useEffect(() => {
    const input = findInputRef.current;
    if (isFindFocusPendingRef.current && input) {
      isFindFocusPendingRef.current = false;
      input.focus();
      input.select();
    }
  });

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
    },
    openFind: () => {
      const view = viewRef.current;
      if (!view || !openFindPanel(view)) {
        return false;
      }
      const input = findInputRef.current;
      if (input) {
        input.focus();
        input.select();
      } else {
        isFindFocusPendingRef.current = true;
      }
      return true;
    }
  }));

  function handleFindQueryChange(query: string) {
    const view = viewRef.current;
    if (view) {
      updateFindQuery(view, query);
    }
  }

  function handleFindStep(direction: FindDirection) {
    const view = viewRef.current;
    if (view) {
      goToMatch(view, direction);
    }
  }

  /** Escape or close: the editor gets focus back with the active match selected. */
  function handleFindClose() {
    const view = viewRef.current;
    if (view) {
      closeFindPanel(view);
      view.focus();
    }
  }

  function handleToolbarAction(id: string) {
    const view = viewRef.current;
    const bridge = bridgeRef.current;
    if (!view || !bridge) {
      return;
    }
    const color = id.startsWith(HIGHLIGHT_OPTION_PREFIX)
      ? id.slice(HIGHLIGHT_OPTION_PREFIX.length)
      : null;
    const command =
      color !== null && isHighlightColor(color)
        ? highlightCommand(color)
        : id === HIGHLIGHT_REMOVE_ID
          ? removeHighlightCommand
          : isToolbarAction(id)
            ? formattingCommand(id, bridge)
            : null;
    if (!command) {
      return;
    }
    const hadToolbarFocus = Boolean(
      toolbar?.host.contains(document.activeElement)
    );
    command(view);
    if (hadToolbarFocus) {
      view.focus();
    }
  }

  function handleImageInput(event: ChangeEvent<HTMLInputElement>) {
    const view = viewRef.current;
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (view && files.length > 0) {
      propsRef.current.onImageFiles(files, selectionOf(view));
    }
  }

  const isMac = isApplePlatform();
  const formattingLabels = props.labels.formatting;
  const toolbarGroups: SelectionToolbarButton[][] | null = toolbar
    ? TOOLBAR_LAYOUT.map(group =>
        group.map(spec => {
          const key = formattingShortcutKey(spec.action);
          return {
            id: spec.action,
            label: formattingLabels.actions[spec.action],
            shortcut: key ? formatShortcutKey(key, isMac) : '',
            ariaKeyShortcuts: key ? ariaShortcutKey(key, isMac) : '',
            icon: spec.icon,
            isActive: spec.isActive(toolbar.formats),
            menu: spec.hasColorMenu
              ? highlightMenu(
                  formattingLabels.highlightColors,
                  toolbar.formats.highlight
                )
              : undefined
          };
        })
      )
    : null;

  return (
    <>
      <div ref={hostRef} className="markdown-editor" />
      <input
        ref={fileInputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        multiple
        hidden
        tabIndex={-1}
        onChange={handleImageInput}
      />
      {toolbar && toolbarGroups
        ? createPortal(
            <SelectionToolbar
              label={formattingLabels.toolbarLabel}
              groups={toolbarGroups}
              tooltip={formattingLabels.withShortcut}
              onAction={handleToolbarAction}
              onEscape={() => viewRef.current?.focus()}
              onFocusChange={isFocused =>
                viewRef.current?.dispatch({
                  effects: setToolbarFocus.of(isFocused)
                })
              }
            />,
            toolbar.host
          )
        : null}
      {findPanel
        ? createPortal(
            <FindBar
              query={findPanel.summary.query}
              matchCount={findPanel.summary.matchCount}
              activeIndex={findPanel.summary.activeIndex}
              labels={props.labels.find}
              inputRef={findInputRef}
              onQueryChange={handleFindQueryChange}
              onNext={() => handleFindStep(FIND_DIRECTIONS.next)}
              onPrevious={() => handleFindStep(FIND_DIRECTIONS.previous)}
              onClose={handleFindClose}
            />,
            findPanel.host
          )
        : null}
    </>
  );
}
