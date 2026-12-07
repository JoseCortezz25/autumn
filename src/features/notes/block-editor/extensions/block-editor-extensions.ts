import type { Extensions } from '@tiptap/core';
import { StarterKit } from '@tiptap/starter-kit';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { BlockEditorKeymap, TabFocusGuard } from './block-editor-keymap';
import { BlockHandleExtension } from './block-handle';
import { BlockPlaceholder } from './block-placeholder';
import { HEADLESS_BLOCK_EDITOR_RUNTIME } from './block-editor-runtime';
import type { BlockEditorRuntime } from './block-editor-runtime';
import { CalloutNode } from './callout-node';
import {
  ColumnLayouts,
  ColumnNode,
  ColumnsNode,
  NoteDocument
} from './columns-node';
import { CodeBlocks } from './code-blocks';
import { FindInNote } from './find-in-note';
import { LinkChipKeys, LinkChipNode } from './link-chip-node';
import { LinkFieldExtension } from './link-field';
import { ListMarkers } from './list-markers';
import { MarkdownPaste } from './markdown-paste';
import { SelectionToolbarExtension } from './selection-toolbar';
import { SlashMenu } from './slash-menu';
import { DatabaseNode } from './database-node';
import { MeetingNode } from './meeting-node';
import { PageLinkNode } from './page-link-node';
import { ImageNode } from './image-node';
import {
  TableCellNode,
  TableHeaderNode,
  TableKeys,
  TableNode,
  TableRowNode
} from './table-node';
import { TableAppearance } from './table-appearance';
import { TableHandles } from './table-handles';
import { TableOfContentsNode } from './table-of-contents-node';
import { WikilinkNode } from './wikilink-node';
import { WikilinkSuggestion } from './wikilink-suggestion';
import { EMPTY_LINK_TITLE_INDEX } from '../../model/link-resolution';
import type { LinkTitleIndex } from '../../model/link-resolution';
import { HighlightMark } from './highlight-mark';
import { InlineCodeMark } from './inline-code-mark';
import { TextColorMark } from './text-color-mark';
import { MarkdownSourceNode } from './markdown-source-node';
import { MarkdownStyleAttributes } from './markdown-style-attributes';
import { MarkdownSync } from './markdown-sync';
import type { SegmentedMarkdown } from '../markdown/markdown-segmenter';

export interface BlockEditorExtensionOptions {
  /** Shown in an empty note. */
  placeholder?: string;
  /** Accessible name of every task checkbox. */
  taskCheckboxLabel?: string;
  /** The note the editor is created with (its source map is built on init). */
  initialMarkdown?: SegmentedMarkdown;
  /** Copy, URL policy and callbacks of the rendered nodes. */
  runtime?: BlockEditorRuntime;
  /** Note titles the editor starts with (link styles, `[[` autocomplete). */
  linkIndex?: LinkTitleIndex;
}

/**
 * A task item whose checkbox is not a Tab stop (Live: toggled with a click
 * or `⌘Enter`, never focused by Tab).
 */
const TaskItemWithoutTabStop = TaskItem.extend({
  addNodeView() {
    const createView = this.parent?.();
    if (!createView) {
      return null;
    }
    return props => {
      const view = createView(props);
      if (view.dom instanceof HTMLElement) {
        view.dom.querySelector('input')?.setAttribute('tabindex', '-1');
      }
      return view;
    };
  }
});

/**
 * The block editor's schema and behaviour: StarterKit's blocks and marks,
 * task lists, tables (`table-node.ts`), highlight, inline code that combines with other marks,
 * link chips for bare URLs (`link-chip-node.ts`), the
 * `markdownSource` fallback block, column layouts, the Markdown style attributes, the
 * app's formatting shortcuts, the editing UI (`/` menu, selection toolbar,
 * `⌘K` link field, find in note, block handle and drag and drop, code
 * blocks, list markers) and the Markdown sync (`markdown-sync.ts`).
 *
 * Deliberately off: StarterKit's trailing node (it would add an empty
 * paragraph, i.e. a blank line, after a final list or code block), link
 * autolinking and link-on-paste (they would add link marks the Markdown does
 * not have) and open-on-click (links open with `⌘`+click, handled by the
 * editor component; link chips also open with a double click or Enter).
 */
export function createBlockEditorExtensions(
  options: BlockEditorExtensionOptions = {}
): Extensions {
  const runtime = options.runtime ?? HEADLESS_BLOCK_EDITOR_RUNTIME;
  return [
    StarterKit.configure({
      document: false,
      code: false,
      trailingNode: false,
      link: {
        openOnClick: false,
        autolink: false,
        linkOnPaste: false,
        HTMLAttributes: {
          target: null,
          rel: 'noopener noreferrer nofollow',
          class: 'block-editor__link'
        }
      }
    }),
    NoteDocument,
    ColumnsNode,
    ColumnNode,
    ColumnLayouts.configure({ runtime }),
    TaskList,
    TaskItemWithoutTabStop.configure({
      nested: true,
      a11y: options.taskCheckboxLabel
        ? { checkboxLabel: () => options.taskCheckboxLabel ?? '' }
        : undefined
    }),
    InlineCodeMark,
    HighlightMark,
    TextColorMark,
    WikilinkNode.configure({
      runtime,
      linkIndex: options.linkIndex ?? EMPTY_LINK_TITLE_INDEX
    }),
    WikilinkSuggestion,
    LinkChipNode.configure({ runtime }),
    LinkChipKeys.configure({ runtime }),
    ImageNode.configure({ runtime }),
    TableNode.configure({ runtime }),
    TableRowNode,
    TableHeaderNode,
    TableCellNode,
    TableKeys,
    TableAppearance,
    TableHandles.configure({ runtime }),
    CalloutNode.configure({ runtime }),
    DatabaseNode.configure({ runtime }),
    MeetingNode.configure({ runtime }),
    PageLinkNode.configure({ runtime }),
    // Reads the note's Markdown: listed before the sync, so its plugin runs
    // after it.
    TableOfContentsNode.configure({ runtime }),
    MarkdownSourceNode,
    MarkdownStyleAttributes,
    BlockEditorKeymap.configure({ runtime }),
    SlashMenu.configure({ runtime }),
    SelectionToolbarExtension.configure({ runtime }),
    LinkFieldExtension.configure({ runtime }),
    FindInNote.configure({ runtime }),
    BlockHandleExtension.configure({ runtime }),
    CodeBlocks.configure({ runtime }),
    ListMarkers,
    MarkdownPaste,
    TabFocusGuard,
    BlockPlaceholder.configure({ text: options.placeholder ?? '' }),
    MarkdownSync.configure({ initial: options.initialMarkdown ?? null })
  ];
}
