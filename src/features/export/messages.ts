export const exportMessages = {
  completed: (notes: number, folder: string) =>
    notes === 1
      ? `Exported 1 note to “${folder}”.`
      : `Exported ${notes} notes to “${folder}”.`,
  images: (images: number) =>
    images === 1 ? '1 image saved.' : `${images} images saved.`,
  missingImages: (missing: number) =>
    missing === 1
      ? '1 image could not be found and kept its original link.'
      : `${missing} images could not be found and kept their original links.`,
  failed: (reason: string) => `Export failed. ${reason}`,
  pdfCompleted: (notes: number, folder: string) =>
    notes === 1
      ? `Exported 1 PDF to “${folder}”.`
      : `Exported ${notes} PDFs to “${folder}”.`,
  pdfProgress: (current: number, total: number) =>
    `Exporting PDF ${current} of ${total}…`,
  pdfFailedNotes: (failed: number) =>
    failed === 1
      ? '1 note could not be exported as PDF.'
      : `${failed} notes could not be exported as PDF.`,
  pdfMissingImages: (missing: number) =>
    missing === 1
      ? '1 image could not be found and was left out.'
      : `${missing} images could not be found and were left out.`,
  /** Copy printed inside the exported PDF files. */
  pdfDocument: {
    pageNumber: (page: number, total: number) => `${page} / ${total}`,
    missingImage: (alt: string) =>
      alt ? `[Image not found: ${alt}]` : '[Image not found]',
    database: '[Embedded database: not included in the PDF]',
    meeting: '[Meeting: not included in the PDF]',
    creator: 'Notacion'
  }
} as const;
