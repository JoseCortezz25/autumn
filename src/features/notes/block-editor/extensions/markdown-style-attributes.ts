import { Extension } from '@tiptap/core';
import {
  BLOCK_MARKS,
  BLOCK_NODES,
  MARKDOWN_STYLE_DEFAULTS
} from './block-schema';

/**
 * Attributes that remember how a block was written in Markdown (bullet
 * marker, ordered delimiter and numbering, tight or loose list, fence and
 * info string, rule marker, emphasis delimiter, link style, line break
 * style). They are not rendered to the DOM (only `tight`, which the
 * stylesheet uses for spacing), so they never reach the clipboard HTML.
 * The block editor writes an edited block back with the same style.
 */

function hiddenAttribute<TValue>(defaultValue: TValue, keepOnSplit = true) {
  return { default: defaultValue, rendered: false, keepOnSplit };
}

/** Tight lists and quotes have no blank line between their blocks. */
function tightAttribute(defaultValue: boolean) {
  return {
    default: defaultValue,
    keepOnSplit: true,
    parseHTML: (element: HTMLElement) =>
      element.getAttribute('data-tight') !== 'false',
    renderHTML: (attributes: Record<string, unknown>) => ({
      'data-tight': attributes.tight === false ? 'false' : 'true'
    })
  };
}

export const MarkdownStyleAttributes = Extension.create({
  name: 'markdownStyleAttributes',

  addGlobalAttributes() {
    return [
      {
        types: [BLOCK_MARKS.bold],
        attributes: {
          delimiter: hiddenAttribute(MARKDOWN_STYLE_DEFAULTS.boldDelimiter)
        }
      },
      {
        types: [BLOCK_MARKS.italic],
        attributes: {
          delimiter: hiddenAttribute(MARKDOWN_STYLE_DEFAULTS.italicDelimiter)
        }
      },
      {
        types: [BLOCK_MARKS.link],
        attributes: {
          markdownStyle: hiddenAttribute(MARKDOWN_STYLE_DEFAULTS.linkStyle)
        }
      },
      {
        types: [BLOCK_NODES.hardBreak],
        attributes: {
          marker: hiddenAttribute(MARKDOWN_STYLE_DEFAULTS.breakMarker)
        }
      },
      {
        types: [BLOCK_NODES.bulletList, BLOCK_NODES.taskList],
        attributes: {
          marker: hiddenAttribute(MARKDOWN_STYLE_DEFAULTS.bulletMarker),
          indent: hiddenAttribute(0),
          tight: tightAttribute(true)
        }
      },
      {
        types: [BLOCK_NODES.orderedList],
        attributes: {
          delimiter: hiddenAttribute(MARKDOWN_STYLE_DEFAULTS.orderedDelimiter),
          numbering: hiddenAttribute(MARKDOWN_STYLE_DEFAULTS.orderedNumbering),
          indent: hiddenAttribute(0),
          tight: tightAttribute(true)
        }
      },
      {
        // `null`, or mark names (outermost first, comma separated) when the
        // source nests marks over the same text in another order.
        types: [BLOCK_NODES.paragraph, BLOCK_NODES.heading],
        attributes: { markOrder: hiddenAttribute<string | null>(null) }
      },
      {
        // `indent`: spaces before `#`. `closing`: what follows the text
        // (trailing spaces, closing `#`s). `setext`: the `===` / `---`
        // underline of a heading written that way. Never copied to the
        // second half of a split heading.
        types: [BLOCK_NODES.heading],
        attributes: {
          indent: hiddenAttribute('', false),
          closing: hiddenAttribute('', false),
          setext: hiddenAttribute('', false)
        }
      },
      {
        // `tight`: no blank line between the blocks of one item. `lazy`:
        // the item's paragraph continues on unindented lines.
        // `blankLinesBefore`: blank lines between the previous item and this
        // one when they differ from the list's (`null`: the list's).
        types: [BLOCK_NODES.listItem, BLOCK_NODES.taskItem],
        attributes: {
          tight: hiddenAttribute(true),
          lazy: hiddenAttribute(false),
          blankLinesBefore: hiddenAttribute<number | null>(null)
        }
      },
      {
        // Explicit marker number when an ordered list has non-sequential
        // numbering (e.g. `1.`, `3.`, `5.`); `null` uses the list's sequence.
        // Never copied to the second half of a split item.
        types: [BLOCK_NODES.listItem],
        attributes: {
          orderNumber: hiddenAttribute<number | null>(null, false)
        }
      },
      {
        // A checked box written `[X]` keeps its capital.
        types: [BLOCK_NODES.taskItem],
        attributes: {
          checkMark: hiddenAttribute(
            MARKDOWN_STYLE_DEFAULTS.taskCheckMark,
            false
          )
        }
      },
      {
        types: [BLOCK_NODES.blockquote],
        attributes: { tight: tightAttribute(false) }
      },
      {
        types: [BLOCK_NODES.codeBlock],
        attributes: {
          fence: hiddenAttribute(MARKDOWN_STYLE_DEFAULTS.fence),
          // Indented by 4 spaces instead of fenced (styled apart).
          indented: {
            ...hiddenAttribute(false),
            rendered: true,
            parseHTML: () => false,
            renderHTML: (attributes: Record<string, unknown>) =>
              attributes.indented === true ? { 'data-indented': 'true' } : {}
          },
          info: {
            ...hiddenAttribute(MARKDOWN_STYLE_DEFAULTS.fenceInfo),
            // Shows the language in the block's top row (CSS).
            rendered: true,
            parseHTML: () => null,
            renderHTML: (attributes: Record<string, unknown>) =>
              typeof attributes.language === 'string' && attributes.language
                ? { 'data-language': attributes.language }
                : {}
          }
        }
      },
      {
        // Blank lines before a nested child block inside a container (quote,
        // callout, list item) when they differ from the container's default
        // (`null`: the container's `tight` spacing).
        types: [
          BLOCK_NODES.paragraph,
          BLOCK_NODES.heading,
          BLOCK_NODES.bulletList,
          BLOCK_NODES.orderedList,
          BLOCK_NODES.taskList,
          BLOCK_NODES.blockquote,
          BLOCK_NODES.callout,
          BLOCK_NODES.codeBlock,
          BLOCK_NODES.horizontalRule,
          BLOCK_NODES.table,
          BLOCK_NODES.tableOfContents,
          BLOCK_NODES.databaseEmbed,
          BLOCK_NODES.meetingEmbed,
          BLOCK_NODES.pageLink
        ],
        attributes: {
          blankLinesBefore: hiddenAttribute<number | null>(null, false)
        }
      },
      {
        types: [BLOCK_NODES.horizontalRule],
        attributes: {
          marker: hiddenAttribute(MARKDOWN_STYLE_DEFAULTS.ruleMarker)
        }
      }
    ];
  }
});
