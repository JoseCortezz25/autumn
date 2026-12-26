/**
 * Public surface of the notes feature for other features: the app's Markdown
 * dialect (parser extensions and the pure helpers that read it), used by the
 * PDF export to render notes the way the live preview shows them.
 */
export {
  HIGHLIGHT_COLOR_ORDER,
  highlightSyntax
} from './editor/highlight-syntax';
export type { HighlightColor } from './editor/highlight-syntax';
export { UNDERLINE_NODES, underlineSyntax } from './editor/underline-syntax';
export { COLOR_SPAN_KINDS, HIGHLIGHT_NODES } from './editor/highlight-syntax';
export { parseImageAlt } from './editor/image-size';
export { codeInfoWord } from './editor/code-languages';
export { highlightContent, tocEntriesOf } from './editor/live-preview-plan';
export type { TocEntry, TocHeading } from './editor/live-preview-plan';
export { parseAlignment, splitTableRow } from './model/markdown-table';
export type { TableAlignment } from './model/markdown-table';
export { fitTableWidths, parseTableWidthsComment } from './model/table-widths';
export type { TableColumnWidth } from './model/table-widths';
export {
  TABLE_METADATA_KINDS,
  tableMetadataKind
} from './model/table-metadata';
export {
  cellTint,
  fitTableStyle,
  parseTableStyleComment,
  tintsByIndex
} from './model/table-style';
export type { TableStyle, TableTint } from './model/table-style';
export { calloutBodyText, parseCalloutMarker } from './model/callout';
export type { CalloutColor } from './model/callout';
export { extractLinks } from './model/wikilink';
export { columnLayoutsOf } from './block-editor/markdown/markdown-segmenter';
export type { ColumnLayoutRange } from './block-editor/markdown/markdown-segmenter';
export { columnWeights } from './block-editor/markdown/column-layout';
export type { WikiLink } from './model/wikilink';
export { NoteIconGlyph } from './ui/atoms/note-icon-glyph';
export type { NoteIconGlyphProps } from './ui/atoms/note-icon-glyph';
export type { NoteIconColor } from './model/note-icon';
