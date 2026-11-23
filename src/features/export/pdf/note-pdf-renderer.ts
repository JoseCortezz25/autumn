import { pdf } from '@react-pdf/renderer';
import type { PdfExportNoteDto } from '../api/export.contracts';
import { buildPdfDocument, collectPdfImageIds } from '../model/markdown-to-pdf';
import { countMissingImages } from '../model/pdf-image-layout';
import type { RenderedNotePdf } from '../model/run-pdf-export';
import { loadPdfImages } from './load-pdf-images';
import { buildNotePdf } from './note-pdf-document';
import type { NotePdfInput } from './note-pdf-document';

/**
 * Entry point of the lazily loaded PDF chunk (`import()` from the export
 * hook), so `@react-pdf/renderer` never grows the initial bundle.
 */

/** Renders a prepared document to PDF bytes. */
export async function renderPdfBytes(input: NotePdfInput): Promise<Uint8Array> {
  const blob = await pdf(buildNotePdf(input)).toBlob();
  return new Uint8Array(await blob.arrayBuffer());
}

/** Markdown → document model → images → PDF bytes for one note. */
export async function renderNotePdf(
  note: PdfExportNoteDto
): Promise<RenderedNotePdf> {
  const blocks = buildPdfDocument(note.content);
  const images = await loadPdfImages(collectPdfImageIds(blocks));
  const bytes = await renderPdfBytes({ title: note.title, blocks, images });
  return { bytes, missingImages: countMissingImages(blocks, images) };
}
