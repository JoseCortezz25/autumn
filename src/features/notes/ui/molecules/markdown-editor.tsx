import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { TableDatabaseSource } from '@/features/databases';
import type {
  PageLinkLabels,
  PageRemovalRequest
} from '../../block-editor/extensions/page-link-node';
import type { ChangeEvent, Ref } from 'react';
import { createPortal } from 'react-dom';
import { EditorSelection, StateEffect, Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { drawSelection } from '@codemirror/view';
import { vim } from '@replit/codemirror-vim';
import { useVimMode } from '../../editor/vim-mode-context';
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
import type { DerivedLinkName } from '../../model/link-chip';
import type { LinkPreviewSource } from '../../model/link-preview-cache';
import type { CodeBlockLabels } from '../../editor/live-preview-widgets';
import { buildDatabaseBlock, mountDatabaseBlock } from '@/features/databases';
import { meetingMarker, mountMeetingBlock } from '@/features/meetings';
import { mountCalloutHeader } from '../mount-callout-header';
import type { CalloutHeaderLabels } from './callout-header';
import { readStyleNonce } from '../../editor/style-nonce';
import {
  formattingCommand,
  highlightCommand,
  removeHighlightCommand,
  removeTextColorCommand,
  textColorCommand
} from '../../editor/formatting-commands';
import { isApplePlatform } from '../../editor/formatting-shortcuts';
import type { FormatState } from '../../editor/formatting-transforms';
import {
  HIGHLIGHT_REMOVE_ID,
  TEXT_COLOR_REMOVE_ID,
  highlightColorOfAction,
  textColorOfAction,
  isToolbarAction,
  selectionToolbarGroups
} from '../selection-toolbar-layout';
import type { MarkdownEditorFormattingLabels } from '../selection-toolbar-layout';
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
import type { SelectionToolbarButton } from './selection-toolbar';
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

export type { MarkdownEditorFormattingLabels };

export interface MarkdownEditorLabels {
  codeBlock: CodeBlockLabels;
  blockedImage: (alt: string) => string;
  brokenImage: (alt: string) => string;
  taskCheckbox: string;
  tocTitle: string;
  tocEmpty: string;
  imageResize: string;
  /** Tooltip of a table column's resize line (block editor). */
  tableColumnResize: string;
  /** Accessible name of the "+" bar under a table (block editor). */
  tableAddRow: string;
  /** Tooltip of the "+" bar under a table (block editor). */
  tableAddRowTitle: string;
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
  /** The name a link chip shows without a page title (block editor). */
  linkChipName: (name: DerivedLinkName) => string;
  formatting: MarkdownEditorFormattingLabels;
  find: FindBarLabels;
  /** Page blocks and `/page` (block editor). */
  pageLink: PageLinkLabels;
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
  /** Cmd/Ctrl+click on a link (and a link chip's double click or Enter). */
  onOpenLink: (href: string) => void;
  /** Page titles and favicons of the block editor's link chips. */
  linkPreviews?: LinkPreviewSource;
  /** Opens a note (from an embedded database row). */
  onOpenNote: (noteId: string) => void;
  /** Creates the database a `/database` command inserts; rejects when it cannot. */
  onCreateDatabase: () => Promise<string>;
  /**
   * Creates the meeting a `/meeting` command inserts (hosted by this note);
   * resolves with its id, rejects when it cannot.
   */
  onCreateMeeting: () => Promise<string>;
  /**
   * The meeting `/meeting` created could not be shown: the editor went away
   * (note switched or closed) before it was created. The caller deletes it,
   * so no meeting is left without a block.
   */
  onMeetingNotInserted: (meetingId: string) => void;
  /** Creates a database from a table (block editor: "Turn into database"). */
  onCreateDatabaseFromTable?: (source: TableDatabaseSource) => Promise<string>;
  /**
   * Creates the child page a `/page` command inserts (block editor);
   * resolves with its id, rejects when it cannot. Without it `/page` does
   * nothing.
   */
  onCreatePage?: () => Promise<string>;
  /** The block of a page `/page` created is in the note (block editor). */
  onPageCreated?: (noteId: string) => void;
  /**
   * An edit removed page blocks (block editor): confirm, then `apply`.
   * Without it the edit applies at once.
   */
  onPageBlocksRemoved?: (request: PageRemovalRequest) => void;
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
  const isVimEnabled = useVimMode();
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
  const [vimStatus, setVimStatus] = useState({
    mode: 'NORMAL',
    line: 1,
    column: 1
  });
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
      mountMeetingBlock: (host, meetingId) =>
        mountMeetingBlock(host, meetingId),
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
      onRequestMeeting: () => {
        propsRef.current
          .onCreateMeeting()
          .then(meetingId => {
            const view = viewRef.current;
            if (!view) {
              propsRef.current.onMeetingNotInserted(meetingId);
              return;
            }
            // The `/query` line was just emptied: the block takes its place.
            const { from } = view.state.doc.lineAt(
              view.state.selection.main.head
            );
            const block = `${meetingMarker(meetingId)}\n`;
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
      isVimEnabled,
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
    const view = viewRef.current;
    const updatePosition = () => {
      const position = view.state.selection.main.head;
      const line = view.state.doc.lineAt(position);
      setVimStatus(current => ({
        ...current,
        line: line.number,
        column: position - line.from + 1
      }));
    };
    view.dispatch({
      effects: StateEffect.appendConfig.of(
        EditorView.updateListener.of(update => {
          if (update.selectionSet || update.docChanged) updatePosition();
        })
      )
    });
    const observer = new MutationObserver(() => {
      const label = host.querySelector('.cm-vim-panel > span')?.textContent;
      if (label)
        setVimStatus(current => ({
          ...current,
          mode: label.replace(/-/g, '').trim()
        }));
    });
    const initialMode = host.querySelector('.cm-vim-panel > span')?.textContent;
    if (initialMode)
      setVimStatus(current => ({
        ...current,
        mode: initialMode.replace(/-/g, '').trim()
      }));
    observer.observe(host, {
      subtree: true,
      childList: true,
      characterData: true
    });
    updatePosition();
    return () => {
      observer.disconnect();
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
    const setup = setupRef.current;
    if (view && setup) {
      view.dispatch({
        effects: setup.vimCompartment.reconfigure(
          isVimEnabled ? [vim({ status: true }), drawSelection()] : []
        )
      });
    }
  }, [isVimEnabled]);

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
    const color = highlightColorOfAction(id);
    const textColor = textColorOfAction(id);
    const command =
      color !== null
        ? highlightCommand(color)
        : textColor !== null
          ? textColorCommand(textColor)
          : id === HIGHLIGHT_REMOVE_ID
            ? removeHighlightCommand
            : id === TEXT_COLOR_REMOVE_ID
              ? removeTextColorCommand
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
    ? selectionToolbarGroups(toolbar.formats, formattingLabels, isMac)
    : null;

  return (
    <>
      <div ref={hostRef} className="markdown-editor" />
      {isVimEnabled && hostRef.current?.closest('.app-shell__pane')
        ? createPortal(
            <div className="vim-status-bar" aria-label="Vim status">
              <span className="vim-status-bar__mode">{vimStatus.mode}</span>
              <span className="vim-status-bar__position">
                Ln {vimStatus.line} · Col {vimStatus.column}
              </span>
            </div>,
            hostRef.current.closest('.app-shell__pane')!
          )
        : null}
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
