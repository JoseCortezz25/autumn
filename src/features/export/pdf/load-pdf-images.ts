import { readImage, toPngBlob } from '@/features/images';
import {
  IMAGE_FORMAT_MIME,
  detectImageFormat,
  isPdfEmbeddable
} from '../model/image-format';
import type { PdfImageAsset } from './note-pdf-document';

/**
 * Loads stored images for a PDF through the existing `read_image` command
 * (raw bytes from SQLite). PNG and JPEG embed as they are; GIF and WebP are
 * redrawn as PNG on a canvas (the first GIF frame). Browser only.
 */
async function loadImage(imageId: string): Promise<PdfImageAsset> {
  const stored = await readImage(imageId);
  const bytes = new Uint8Array(await stored.arrayBuffer());
  const format = detectImageFormat(bytes);
  if (!format) {
    throw new Error('Unsupported image format.');
  }
  const typed = new Blob([bytes], { type: IMAGE_FORMAT_MIME[format] });
  const source = isPdfEmbeddable(format) ? typed : await toPngBlob(typed);
  // Oriented size (EXIF), matching how the PDF renderer places JPEGs.
  const bitmap = await createImageBitmap(source);
  try {
    return { source, width: bitmap.width, height: bitmap.height };
  } finally {
    bitmap.close();
  }
}

/**
 * The images that could be loaded, by id. One at a time, to keep memory
 * bounded; an image that fails is simply left out (it renders as a
 * placeholder and never fails the export).
 */
export async function loadPdfImages(
  imageIds: ReadonlyArray<string>
): Promise<Map<string, PdfImageAsset>> {
  const assets = new Map<string, PdfImageAsset>();
  for (const imageId of imageIds) {
    try {
      assets.set(imageId, await loadImage(imageId));
    } catch {
      // Missing or unreadable: the PDF shows a placeholder instead.
    }
  }
  return assets;
}
