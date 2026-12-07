import type {
  CalloutColor,
  HighlightColor,
  TableAlignment,
  TableTint
} from '@/features/notes';

/**
 * A small document model for PDF export, built from note Markdown by
 * `markdown-to-pdf.ts` and turned into react-pdf elements by
 * `pdf/note-pdf-document.tsx`. It holds no UI copy and no image bytes, so it
 * is pure and node-testable.
 */

/** How a run of text looks; inline Markdown nests into these flags. */
export interface PdfTextStyle {
  isBold: boolean;
  isItalic: boolean;
  isCode: boolean;
  isStrike: boolean;
  isUnderline: boolean;
  /** `==text==` / `=={color}text==` background, or `null`. */
  highlight: HighlightColor | null;
  /** `=={color:text}text==` text color, or `null`. */
  textColor: HighlightColor | null;
  /** Target of a clickable external link, or `null`. */
  href: string | null;
  /** `[[Note title]]` (styled, not clickable: the target is another note). */
  isWikilink: boolean;
}

export const PLAIN_TEXT_STYLE: PdfTextStyle = {
  isBold: false,
  isItalic: false,
  isCode: false,
  isStrike: false,
  isUnderline: false,
  highlight: null,
  textColor: null,
  href: null,
  isWikilink: false
};

export type PdfInline =
  | { kind: 'text'; text: string; style: PdfTextStyle }
  /** A hard line break (`\` or two spaces at the end of a line). */
  | { kind: 'break' };

/** An image reference: `![alt|N](autumn-image://<id>)`. */
export interface PdfImageRef {
  /** Stored image id, or `null` when the source is not an app image. */
  imageId: string | null;
  /** Alt text without the `|N` size part. */
  alt: string;
  /** Width from `|N` in CSS pixels, or `null` for the natural width. */
  width: number | null;
}

export const PDF_TASK_STATES = {
  open: 'open',
  done: 'done'
} as const;

export type PdfTaskState =
  (typeof PDF_TASK_STATES)[keyof typeof PDF_TASK_STATES];

export interface PdfListItem {
  /** Checkbox of a task item, or `null` for a plain item. */
  taskState: PdfTaskState | null;
  blocks: PdfBlock[];
}

/** One line of a `[TOC]` block. */
export interface PdfTocEntry {
  /** Nesting depth (0 = outermost). */
  depth: number;
  /** Outline number: `1.`, `2.1`… */
  number: string;
  text: string;
  /** Anchor of the heading it links to, or `null` when it has none. */
  anchor: string | null;
}

export type PdfBlock =
  | {
      kind: 'heading';
      level: number;
      content: PdfInline[];
      /** Target of table-of-contents links (ATX headings only). */
      anchor: string | null;
    }
  | { kind: 'paragraph'; content: PdfInline[] }
  | {
      kind: 'list';
      isOrdered: boolean;
      /** First number of an ordered list. */
      start: number;
      items: PdfListItem[];
    }
  | { kind: 'quote'; blocks: PdfBlock[] }
  | { kind: 'callout'; color: CalloutColor; blocks: PdfBlock[] }
  | { kind: 'code'; language: string; text: string }
  | { kind: 'rule' }
  | {
      kind: 'table';
      alignments: TableAlignment[];
      header: PdfInline[][];
      rows: PdfInline[][][];
      /**
       * Relative column widths, one per column, from the note's
       * `<!-- table-widths: … -->` line; absent: the columns share the
       * width equally.
       */
      columnWeights?: number[];
      /**
       * The note's `<!-- table-style: … -->` line, when it has one: the
       * header row (off: the first row is drawn as a body row) and header
       * column, and each cell's tint (its row's, else its column's).
       */
      style?: PdfTableStyle;
    }
  | { kind: 'toc'; entries: PdfTocEntry[] }
  /** One line of images: 2+ images share the line's width side by side. */
  | { kind: 'images'; images: PdfImageRef[] }
  /** An embedded database (rendered as a short placeholder). */
  | { kind: 'database' }
  /** A meeting block, a marker line (rendered as a short placeholder). */
  | { kind: 'meeting' }
  /** A column layout: columns side by side, each its share of the width. */
  | { kind: 'columns'; columns: PdfColumn[] };

/** How a table with a style comment is drawn. */
export interface PdfTableStyle {
  headerRow: boolean;
  headerColumn: boolean;
  /** One per row (the header row first), each a tint per column (`null`: none). */
  cellTints: Array<Array<TableTint | null>>;
}

/** One column of a layout. */
export interface PdfColumn {
  /** Relative share of the layout's width (`width="40%"`: 40). */
  weight: number;
  blocks: PdfBlock[];
}
