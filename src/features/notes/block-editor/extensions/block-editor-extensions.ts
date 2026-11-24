import type { Extensions } from '@tiptap/core';
import { StarterKit } from '@tiptap/starter-kit';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { BlockEditorKeymap } from './block-editor-keymap';
import { BlockPlaceholder } from './block-placeholder';
import { HighlightMark } from './highlight-mark';
import { InlineCodeMark } from './inline-code-mark';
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
}

/**
 * The block editor's schema and behaviour: StarterKit's blocks and marks,
 * task lists, highlight, inline code that combines with other marks, the
 * `markdownSource` fallback block, the Markdown style attributes, the
 * app's formatting shortcuts and the Markdown sync (`markdown-sync.ts`).
 *
 * Deliberately off: StarterKit's trailing node (it would add an empty
 * paragraph, i.e. a blank line, after a final list or code block), link
 * autolinking and link-on-paste (they would add link marks the Markdown does
 * not have) and open-on-click (links open with `⌘`+click, handled by the
 * editor component).
 */
export function createBlockEditorExtensions(
  options: BlockEditorExtensionOptions = {}
): Extensions {
  return [
    StarterKit.configure({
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
    TaskList,
    TaskItem.configure({
      nested: true,
      a11y: options.taskCheckboxLabel
        ? { checkboxLabel: () => options.taskCheckboxLabel ?? '' }
        : undefined
    }),
    InlineCodeMark,
    HighlightMark,
    MarkdownSourceNode,
    MarkdownStyleAttributes,
    BlockEditorKeymap,
    BlockPlaceholder.configure({ text: options.placeholder ?? '' }),
    MarkdownSync.configure({ initial: options.initialMarkdown ?? null })
  ];
}
