/**
 * Names of the block editor's ProseMirror node and mark types, and the
 * attributes that keep the Markdown source style of a block (marker, fence,
 * delimiter…) so that writing an edited block reproduces the style it was
 * written in. The Markdown parser, the renderer and the extensions share
 * these names.
 */

export const BLOCK_NODES = {
  doc: 'doc',
  text: 'text',
  paragraph: 'paragraph',
  heading: 'heading',
  blockquote: 'blockquote',
  codeBlock: 'codeBlock',
  horizontalRule: 'horizontalRule',
  hardBreak: 'hardBreak',
  bulletList: 'bulletList',
  orderedList: 'orderedList',
  listItem: 'listItem',
  taskList: 'taskList',
  taskItem: 'taskItem',
  /** `[[target|alias]]`: an inline chip. */
  wikilink: 'wikilink',
  /** A bare `https://…` / `www.…` URL or `<https://…>` autolink: an inline chip. */
  linkChip: 'linkChip',
  /** `![alt|N](src "title")`: an inline image (block-sized on its own line). */
  image: 'image',
  /** A GFM table: a header row, then body rows. */
  table: 'table',
  /** A row of a table. */
  tableRow: 'tableRow',
  /** A header cell (the first row): inline content, one line. */
  tableHeader: 'tableHeader',
  /** A body cell: inline content, one line. */
  tableCell: 'tableCell',
  /** `> [!callout <color> <icon>]` and its body. */
  callout: 'callout',
  /** A `[TOC]` line. */
  tableOfContents: 'tableOfContents',
  /** A `autumn-database` fence: the embedded database table. */
  databaseEmbed: 'databaseEmbed',
  /** A `<!-- meeting: <id> -->` line: the meeting's block (contract §14). */
  meetingEmbed: 'meetingEmbed',
  /** A `<!-- page: <id> -->` line: a child page (live title, opens it). */
  pageLink: 'pageLink',
  /** A column layout (`:::: columns`): 2–5 columns side by side, top level only. */
  columns: 'columns',
  /** One column of a layout (`::: column`): any blocks but another layout. */
  column: 'column',
  markdownSource: 'markdownSource'
} as const;

export type BlockNodeName = (typeof BLOCK_NODES)[keyof typeof BLOCK_NODES];

export const BLOCK_MARKS = {
  link: 'link',
  bold: 'bold',
  italic: 'italic',
  strike: 'strike',
  underline: 'underline',
  highlight: 'highlight',
  textColor: 'textColor',
  code: 'code'
} as const;

export type BlockMarkName = (typeof BLOCK_MARKS)[keyof typeof BLOCK_MARKS];

/**
 * How marks covering exactly the same text nest when written, outermost
 * first (`[**x**](url)`, `**==x==**`). A paragraph or heading whose source
 * nests them differently keeps its own order in `markOrder`. Inline code is
 * always innermost: Markdown cannot nest marks inside a code span.
 */
export const DEFAULT_MARK_NESTING: ReadonlyArray<BlockMarkName> = [
  BLOCK_MARKS.link,
  BLOCK_MARKS.bold,
  BLOCK_MARKS.italic,
  BLOCK_MARKS.strike,
  BLOCK_MARKS.underline,
  BLOCK_MARKS.highlight,
  BLOCK_MARKS.textColor,
  BLOCK_MARKS.code
];

/** How a link mark is written. */
export const LINK_STYLES = {
  /** `[text](url "title")` */
  inline: 'inline',
  /** `<url>` */
  autolink: 'autolink',
  /** A bare `https://…` / `www.…` URL (GFM). */
  bare: 'bare'
} as const;

export type LinkStyle = (typeof LINK_STYLES)[keyof typeof LINK_STYLES];

/** How an ordered list numbers its items. */
export const LIST_NUMBERING = {
  /** `1.` `2.` `3.` */
  increment: 'increment',
  /** `1.` `1.` `1.` */
  repeat: 'repeat'
} as const;

export type ListNumbering =
  (typeof LIST_NUMBERING)[keyof typeof LIST_NUMBERING];

/**
 * Defaults of the style attributes: what the editor writes for blocks the
 * user creates (the same Markdown the Raw/Live editor writes).
 */
export const MARKDOWN_STYLE_DEFAULTS = {
  boldDelimiter: '**',
  italicDelimiter: '*',
  codeDelimiter: '`',
  linkStyle: LINK_STYLES.inline,
  /** A line break inside a paragraph is written as a plain line break. */
  breakMarker: '',
  bulletMarker: '-',
  orderedDelimiter: '.',
  orderedNumbering: LIST_NUMBERING.increment,
  fence: '```',
  fenceInfo: '',
  ruleMarker: '---',
  /** A checked task box: `[x]`. */
  taskCheckMark: 'x',
  /** Body lines of a callout start with `> `. */
  calloutBodyPrefix: '> ',
  /** A callout the editor creates (the slash menu's `/callout`). */
  calloutMarker: '> [!callout gray info]'
} as const;
