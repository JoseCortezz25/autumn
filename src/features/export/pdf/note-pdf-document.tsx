import {
  Document,
  Font,
  Image,
  Link,
  Page,
  Polyline,
  StyleSheet,
  Svg,
  Text,
  View
} from '@react-pdf/renderer';
import type { DocumentProps, Styles } from '@react-pdf/renderer';
import { Fragment } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type {
  CalloutColor,
  HighlightColor,
  TableAlignment,
  TableTint
} from '@/features/notes';
import { exportMessages } from '../messages';
import { PDF_TASK_STATES } from '../model/pdf-document';
import type {
  PdfBlock,
  PdfColumn,
  PdfImageRef,
  PdfInline,
  PdfListItem,
  PdfTaskState,
  PdfTextStyle,
  PdfTocEntry
} from '../model/pdf-document';
import { placeImageRow } from '../model/pdf-image-layout';
import type { ImageDimensions } from '../model/pdf-image-layout';
import { toWinAnsiText } from '../model/win-ansi-text';

/**
 * PDF layout of a note: the document model as react-pdf elements. Letter
 * pages with ~2 cm margins, the light theme (a PDF never follows dark mode),
 * the note title on top and page numbers in the footer. Text uses the
 * built-in Helvetica and Courier, so it renders the same on every platform.
 *
 * These are render functions for react-pdf primitives, not app UI
 * components: nothing here touches the DOM, IPC or stores.
 */

type PdfStyle = Styles[string];

/** A loaded image the PDF can embed (PNG or JPEG) and its size in pixels. */
export interface PdfImageAsset extends ImageDimensions {
  source: Blob;
}

export interface NotePdfInput {
  title: string;
  blocks: ReadonlyArray<PdfBlock>;
  images: ReadonlyMap<string, PdfImageAsset>;
}

// Words never break with a hyphen: notes are not typeset prose.
Font.registerHyphenationCallback(word => [word]);

const PAGE = { width: 612, height: 792 };
/** ≈ 2 cm. */
const PAGE_MARGIN = 57;
const FOOTER_OFFSET = 26;
const CONTENT_WIDTH = PAGE.width - PAGE_MARGIN * 2;
const MAX_IMAGE_HEIGHT = PAGE.height - PAGE_MARGIN * 2 - 40;
const BODY_SIZE = 11;
const LINE_HEIGHT = 1.45;
const CODE_SIZE = 9.5;
const BLOCK_GAP = 8;
const COMPACT_GAP = 3;
const LIST_MARKER_WIDTH = 18;
const QUOTE_INSET = 13;
const CALLOUT_PADDING = 11;
const IMAGE_GAP = 8;
/** Space between the columns of a column layout. */
const COLUMN_GAP = 18;
const TOC_INDENT = 14;
const HEADING_SIZES = [19, 15.5, 13, 11.5, 10.5, 9.5];
/** WinAnsi 0xA0: kept by the layout where a plain space would be trimmed. */
const NO_BREAK_SPACE = ' ';

/** Light theme colors (`tokens.css`), translucent ones flattened over white. */
const COLORS = {
  text: '#22201d',
  muted: '#5f5b55',
  subtle: '#8a857d',
  border: '#e6e2db',
  borderStrong: '#d6d1c8',
  codeBackground: '#f3f0ea',
  tableHeader: '#f4f2ee',
  link: '#a8441c',
  accent: '#b4491f',
  quoteBorder: '#e5bfb1',
  page: '#ffffff'
};

const HIGHLIGHTS: Readonly<
  Record<HighlightColor, { background: string; text: string }>
> = {
  yellow: { background: '#fdea9d', text: '#7a4a00' },
  orange: { background: '#fedabd', text: '#8a3a0c' },
  red: { background: '#fdd4d4', text: '#9b1c1c' },
  pink: { background: '#fcd5e9', text: '#99204f' },
  purple: { background: '#e3dafd', text: '#57369e' },
  blue: { background: '#cce2fd', text: '#1e4f94' },
  teal: { background: '#bcf1eb', text: '#0f5f57' },
  green: { background: '#c1f4d4', text: '#1d6634' },
  gray: { background: '#e9e8e7', text: '#44403c' }
};

/**
 * Row and column tints (`<!-- table-style: … -->`): each highlight
 * background halfway to white, the soft wash the block editor shows.
 */
const TABLE_TINTS: Readonly<Record<TableTint, string>> = {
  yellow: '#fef5ce',
  orange: '#ffedde',
  red: '#feeaea',
  pink: '#feeaf4',
  purple: '#f1edfe',
  blue: '#e6f1fe',
  teal: '#def8f5',
  green: '#e0faea',
  gray: '#f4f4f3'
};

const CALLOUT_BACKGROUNDS: Readonly<Record<CalloutColor, string>> = {
  gray: '#f3f2f2',
  blue: '#e3effe',
  green: '#ddf9e7',
  yellow: '#fef3c9',
  pink: '#fde8f3',
  purple: '#f0ebfe'
};

const TEXT_ALIGN: Readonly<
  Record<'left' | 'center' | 'right', 'left' | 'center' | 'right'>
> = { left: 'left', center: 'center', right: 'right' };

const styles = StyleSheet.create({
  page: {
    paddingTop: PAGE_MARGIN,
    paddingBottom: PAGE_MARGIN,
    paddingHorizontal: PAGE_MARGIN,
    backgroundColor: COLORS.page
  },
  /*
   * Body typography lives on a wrapper, not on the page: a unitless
   * `lineHeight` on the page hides the `render` footer, and it only resolves
   * against `fontSize` when both sit on the same node.
   */
  body: {
    color: COLORS.text,
    fontFamily: 'Helvetica',
    fontSize: BODY_SIZE,
    lineHeight: LINE_HEIGHT
  },
  footer: {
    position: 'absolute',
    bottom: FOOTER_OFFSET,
    left: PAGE_MARGIN,
    right: PAGE_MARGIN,
    textAlign: 'center',
    fontSize: 9,
    color: COLORS.subtle
  },
  title: {
    fontSize: 22,
    fontWeight: 'bold',
    lineHeight: 1.25,
    marginBottom: 16,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border
  },
  heading: { fontWeight: 'bold', lineHeight: 1.3, paddingTop: 6 },
  row: { flexDirection: 'row' },
  grow: { flexGrow: 1, flexBasis: 0 },
  listMarker: { alignItems: 'flex-end', paddingRight: 6 },
  bullet: { width: 4.5, height: 4.5, borderRadius: 2.25, marginTop: 6 },
  taskBox: {
    width: 9,
    height: 9,
    marginTop: 3.5,
    borderWidth: 1,
    borderColor: COLORS.subtle,
    borderRadius: 2,
    alignItems: 'center',
    justifyContent: 'center'
  },
  taskDone: { color: COLORS.subtle, textDecoration: 'line-through' },
  quote: {
    borderLeftWidth: 3,
    borderLeftColor: COLORS.quoteBorder,
    paddingLeft: QUOTE_INSET - 3,
    color: COLORS.muted
  },
  callout: { padding: CALLOUT_PADDING, borderRadius: 6 },
  code: {
    backgroundColor: COLORS.codeBackground,
    borderRadius: 4,
    padding: 8,
    fontFamily: 'Courier',
    fontSize: CODE_SIZE,
    lineHeight: 1.35
  },
  rule: { borderBottomWidth: 1, borderBottomColor: COLORS.border },
  table: {
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderColor: COLORS.borderStrong
  },
  tableCell: {
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingVertical: 3,
    paddingHorizontal: 5
  },
  tableHeader: { backgroundColor: COLORS.tableHeader, fontWeight: 'bold' },
  imageRow: { flexDirection: 'row', alignItems: 'flex-end' },
  columns: { flexDirection: 'row', alignItems: 'flex-start' },
  placeholder: { color: COLORS.subtle, fontStyle: 'italic' },
  tocLink: { color: COLORS.text, textDecoration: 'none' }
});

interface RenderContext {
  /** Width of the text column at this nesting level, in points. */
  width: number;
  images: ReadonlyMap<string, PdfImageAsset>;
  /** Space below each block (tighter inside list items). */
  gap: number;
  /** Last block of its container: no space below, the container pads. */
  isLast: boolean;
  /** Nesting of unordered lists (picks the bullet shape). */
  bulletDepth: number;
}

function safeText(text: string): string {
  return toWinAnsiText(text);
}

/** Code keeps its indentation: leading spaces become no-break spaces. */
function codeText(text: string): string {
  return safeText(text)
    .split('\n')
    .map(line =>
      line.replace(/^ +/, spaces => NO_BREAK_SPACE.repeat(spaces.length))
    )
    .join('\n');
}

function spacing(ctx: RenderContext): PdfStyle {
  return { marginBottom: ctx.isLast ? 0 : ctx.gap };
}

function decorationOf(style: PdfTextStyle): PdfStyle['textDecoration'] {
  const isUnderline = style.isUnderline || style.href !== null;
  if (isUnderline && style.isStrike) {
    return 'underline line-through';
  }
  if (isUnderline) {
    return 'underline';
  }
  return style.isStrike ? 'line-through' : undefined;
}

/**
 * Style of one run. Only active flags are set, so a run inherits the rest
 * from its block (bold headings, muted quotes, struck-through done tasks).
 */
function runStyle(style: PdfTextStyle, fontSize: number): PdfStyle {
  const highlight = style.highlight ? HIGHLIGHTS[style.highlight] : null;
  const textColor = style.textColor ? HIGHLIGHTS[style.textColor].text : null;
  const decoration = decorationOf(style);
  return {
    ...(style.isBold ? { fontWeight: 'bold' } : {}),
    ...(style.isItalic ? { fontStyle: 'italic' } : {}),
    ...(decoration ? { textDecoration: decoration } : {}),
    ...(style.isCode
      ? {
          fontFamily: 'Courier',
          fontSize: fontSize * 0.92,
          backgroundColor: COLORS.codeBackground
        }
      : {}),
    ...(style.isWikilink ? { color: COLORS.accent } : {}),
    ...(style.href ? { color: COLORS.link } : {}),
    ...(textColor ? { color: textColor } : {}),
    ...(highlight
      ? { backgroundColor: highlight.background, color: highlight.text }
      : {})
  };
}

function renderInlines(
  content: ReadonlyArray<PdfInline>,
  fontSize: number
): ReactNode[] {
  return content.map((inline, index) => {
    if (inline.kind === 'break') {
      return '\n';
    }
    const text = (
      <Text key={index} style={runStyle(inline.style, fontSize)}>
        {safeText(inline.text)}
      </Text>
    );
    return inline.style.href ? (
      <Link key={index} src={inline.style.href}>
        {text}
      </Link>
    ) : (
      text
    );
  });
}

function renderHeading(
  block: Extract<PdfBlock, { kind: 'heading' }>,
  ctx: RenderContext
): ReactElement {
  const fontSize = HEADING_SIZES[block.level - 1] ?? BODY_SIZE;
  return (
    <Text
      id={block.anchor ?? undefined}
      style={[styles.heading, { fontSize }, spacing(ctx)]}
      minPresenceAhead={2 * BODY_SIZE * LINE_HEIGHT}
    >
      {renderInlines(block.content, fontSize)}
    </Text>
  );
}

function renderBullet(depth: number): ReactElement {
  const shapes: PdfStyle[] = [
    { backgroundColor: COLORS.text },
    { borderWidth: 0.8, borderColor: COLORS.text },
    { backgroundColor: COLORS.text, borderRadius: 0 }
  ];
  return <View style={[styles.bullet, shapes[depth % shapes.length]]} />;
}

/** A small drawn box: ☐/☑ have no glyph in the standard fonts. */
function renderTaskBox(state: PdfTaskState): ReactElement {
  if (state === PDF_TASK_STATES.open) {
    return <View style={styles.taskBox} />;
  }
  return (
    <View
      style={[
        styles.taskBox,
        { backgroundColor: COLORS.accent, borderColor: COLORS.accent }
      ]}
    >
      <Svg width={7} height={7} viewBox="0 0 10 10">
        <Polyline
          points="1.8,5.2 4.2,7.6 8.4,2.6"
          stroke={COLORS.page}
          strokeWidth={1.8}
          fill="none"
        />
      </Svg>
    </View>
  );
}

function renderListItem(
  item: PdfListItem,
  marker: ReactElement,
  markerWidth: number,
  ctx: RenderContext
): ReactElement {
  const blocks = renderBlocks(item.blocks, {
    ...ctx,
    width: ctx.width - markerWidth,
    gap: COMPACT_GAP
  });
  // Only the task's own line is struck through, not its nested items.
  const isDone = item.taskState === PDF_TASK_STATES.done;
  return (
    <View style={[styles.row, spacing(ctx)]}>
      <View style={[styles.listMarker, { width: markerWidth }]}>{marker}</View>
      <View style={styles.grow}>
        <View style={isDone ? styles.taskDone : {}}>{blocks.slice(0, 1)}</View>
        {blocks.slice(1)}
      </View>
    </View>
  );
}

function renderList(
  block: Extract<PdfBlock, { kind: 'list' }>,
  ctx: RenderContext
): ReactElement {
  const lastNumber = block.start + block.items.length - 1;
  const markerWidth = block.isOrdered
    ? Math.max(LIST_MARKER_WIDTH, String(lastNumber).length * 6.2 + 10)
    : LIST_MARKER_WIDTH;
  const itemContext: RenderContext = {
    ...ctx,
    gap: COMPACT_GAP,
    bulletDepth: block.isOrdered ? ctx.bulletDepth : ctx.bulletDepth + 1
  };
  return (
    <View style={spacing(ctx)}>
      {block.items.map((item, index) => {
        const marker = item.taskState ? (
          renderTaskBox(item.taskState)
        ) : block.isOrdered ? (
          <Text>{`${block.start + index}.`}</Text>
        ) : (
          renderBullet(ctx.bulletDepth)
        );
        return (
          <Fragment key={index}>
            {renderListItem(item, marker, markerWidth, {
              ...itemContext,
              isLast: index === block.items.length - 1
            })}
          </Fragment>
        );
      })}
    </View>
  );
}

function cellAlign(alignment: TableAlignment | undefined): PdfStyle {
  return alignment ? { textAlign: TEXT_ALIGN[alignment] } : {};
}

function renderTable(
  block: Extract<PdfBlock, { kind: 'table' }>,
  ctx: RenderContext
): ReactElement {
  const fontSize = BODY_SIZE - 1;
  const { style } = block;
  const hasHeaderRow = style?.headerRow ?? true;
  const hasHeaderColumn = style?.headerColumn ?? false;
  const renderRow = (cells: PdfInline[][], row: number) => (
    <View style={styles.row} wrap={false} key={row}>
      {cells.map((cell, index) => {
        const isHeader =
          (row === 0 && hasHeaderRow) || (index === 0 && hasHeaderColumn);
        const tint = style?.cellTints[row]?.[index] ?? null;
        return (
          <View
            key={index}
            style={[
              styles.tableCell,
              block.columnWeights
                ? { flexGrow: block.columnWeights[index] ?? 1, flexBasis: 0 }
                : styles.grow,
              isHeader ? styles.tableHeader : {},
              tint ? { backgroundColor: TABLE_TINTS[tint] } : {}
            ]}
          >
            <Text style={[{ fontSize }, cellAlign(block.alignments[index])]}>
              {renderInlines(cell, fontSize)}
            </Text>
          </View>
        );
      })}
    </View>
  );
  return (
    <View style={[styles.table, spacing(ctx)]}>
      {renderRow(block.header, 0)}
      {block.rows.map((row, index) => renderRow(row, index + 1))}
    </View>
  );
}

function renderToc(
  entries: ReadonlyArray<PdfTocEntry>,
  ctx: RenderContext
): ReactElement | null {
  if (entries.length === 0) {
    return null;
  }
  return (
    <View style={spacing(ctx)}>
      {entries.map((entry, index) => {
        const label = safeText(`${entry.number} ${entry.text}`);
        return (
          <Text key={index} style={{ marginLeft: entry.depth * TOC_INDENT }}>
            {entry.anchor ? (
              <Link src={`#${entry.anchor}`} style={styles.tocLink}>
                {label}
              </Link>
            ) : (
              label
            )}
          </Text>
        );
      })}
    </View>
  );
}

/**
 * One line of images. Found images share the column width side by side;
 * missing ones become a short placeholder line, so the export never fails.
 */
function renderImages(
  images: ReadonlyArray<PdfImageRef>,
  ctx: RenderContext
): ReactElement {
  const placed = placeImageRow(images, ctx.images, {
    maxWidth: ctx.width,
    maxHeight: MAX_IMAGE_HEIGHT,
    gap: IMAGE_GAP
  });
  const found = placed.flatMap(item => (item.kind === 'image' ? [item] : []));
  const missing = placed.flatMap(item =>
    item.kind === 'missing' ? [item.ref] : []
  );
  return (
    <View style={spacing(ctx)}>
      {found.length > 0 ? (
        <View style={styles.imageRow} wrap={false}>
          {found.map((item, index) => (
            <Image
              key={index}
              src={item.asset.source}
              style={{
                width: item.box.width,
                height: item.box.height,
                marginRight: index < found.length - 1 ? IMAGE_GAP : 0
              }}
            />
          ))}
        </View>
      ) : null}
      {missing.map((ref, index) => (
        <Text key={index} style={styles.placeholder}>
          {safeText(exportMessages.pdfDocument.missingImage(ref.alt))}
        </Text>
      ))}
    </View>
  );
}

/** A column layout: its columns side by side, each its share of the width. */
function renderColumns(
  columns: ReadonlyArray<PdfColumn>,
  ctx: RenderContext
): ReactElement {
  const total = columns.reduce((sum, column) => sum + column.weight, 0) || 1;
  const available = ctx.width - COLUMN_GAP * (columns.length - 1);
  return (
    <View style={[styles.columns, spacing(ctx)]}>
      {columns.map((column, index) => {
        const width = (available * column.weight) / total;
        return (
          <View
            key={index}
            style={{
              width,
              marginRight: index < columns.length - 1 ? COLUMN_GAP : 0
            }}
          >
            {renderBlocks(column.blocks, { ...ctx, width, gap: BLOCK_GAP })}
          </View>
        );
      })}
    </View>
  );
}

function renderBlock(block: PdfBlock, ctx: RenderContext): ReactNode {
  switch (block.kind) {
    case 'heading':
      return renderHeading(block, ctx);
    case 'paragraph':
      return (
        <Text style={spacing(ctx)}>
          {renderInlines(block.content, BODY_SIZE)}
        </Text>
      );
    case 'list':
      return renderList(block, ctx);
    case 'quote':
      return (
        <View style={[styles.quote, spacing(ctx)]}>
          {renderBlocks(block.blocks, {
            ...ctx,
            width: ctx.width - QUOTE_INSET,
            gap: BLOCK_GAP
          })}
        </View>
      );
    case 'callout':
      return (
        <View
          style={[
            styles.callout,
            { backgroundColor: CALLOUT_BACKGROUNDS[block.color] },
            spacing(ctx)
          ]}
        >
          {renderBlocks(block.blocks, {
            ...ctx,
            width: ctx.width - CALLOUT_PADDING * 2,
            gap: BLOCK_GAP
          })}
        </View>
      );
    case 'code':
      return (
        <View style={[styles.code, spacing(ctx)]}>
          <Text>{codeText(block.text) || ' '}</Text>
        </View>
      );
    case 'rule':
      return (
        <View style={[styles.rule, { marginTop: ctx.gap }, spacing(ctx)]} />
      );
    case 'table':
      return renderTable(block, ctx);
    case 'toc':
      return renderToc(block.entries, ctx);
    case 'images':
      return renderImages(block.images, ctx);
    case 'database':
      return (
        <Text style={[styles.placeholder, spacing(ctx)]}>
          {exportMessages.pdfDocument.database}
        </Text>
      );
    case 'meeting':
      return (
        <Text style={[styles.placeholder, spacing(ctx)]}>
          {exportMessages.pdfDocument.meeting}
        </Text>
      );
    case 'columns':
      return renderColumns(block.columns, ctx);
    default:
      return null;
  }
}

function renderBlocks(
  blocks: ReadonlyArray<PdfBlock>,
  ctx: RenderContext
): ReactNode[] {
  return blocks.map((block, index) => (
    <Fragment key={index}>
      {renderBlock(block, { ...ctx, isLast: index === blocks.length - 1 })}
    </Fragment>
  ));
}

/** The react-pdf document of one note. */
export function buildNotePdf(input: NotePdfInput): ReactElement<DocumentProps> {
  return (
    <Document
      title={input.title}
      creator={exportMessages.pdfDocument.creator}
      producer={exportMessages.pdfDocument.creator}
    >
      <Page size="LETTER" style={styles.page} wrap>
        <View style={styles.body}>
          <Text style={styles.title}>{safeText(input.title)}</Text>
          {renderBlocks(input.blocks, {
            width: CONTENT_WIDTH,
            images: input.images,
            gap: BLOCK_GAP,
            isLast: false,
            bulletDepth: 0
          })}
        </View>
        <Text
          style={styles.footer}
          fixed
          render={({ pageNumber, totalPages }) =>
            exportMessages.pdfDocument.pageNumber(pageNumber, totalPages)
          }
        />
      </Page>
    </Document>
  );
}
