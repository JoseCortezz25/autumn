import { describe, expect, it } from 'vitest';
import {
  pdfProgressNotice,
  summarizeExport,
  summarizePdfExport
} from './export-summary';

const base = {
  notesWritten: 0,
  imagesWritten: 0,
  missingImages: 0,
  folderName: null
};

describe('summarizeExport', () => {
  it('stays silent when the user cancels the folder picker', () => {
    expect(summarizeExport({ ...base, outcome: 'cancelled' })).toBeNull();
  });

  it('summarizes a successful export', () => {
    expect(
      summarizeExport({
        ...base,
        outcome: 'completed',
        notesWritten: 3,
        imagesWritten: 1,
        folderName: 'Work'
      })
    ).toEqual({
      tone: 'success',
      message: 'Exported 3 notes to “Work”. 1 image saved.'
    });
  });

  it('warns about missing images', () => {
    expect(
      summarizeExport({
        ...base,
        outcome: 'completed',
        notesWritten: 1,
        missingImages: 2,
        folderName: 'Desktop'
      })
    ).toEqual({
      tone: 'warning',
      message:
        'Exported 1 note to “Desktop”. 2 images could not be found and kept their original links.'
    });
  });
});

describe('summarizePdfExport', () => {
  const result = {
    ...base,
    outcome: 'completed' as const,
    notesWritten: 3,
    folderName: 'Work'
  };

  it('summarizes a complete PDF export', () => {
    expect(
      summarizePdfExport({ result, failedNotes: 0, missingImages: 0 })
    ).toEqual({ tone: 'success', message: 'Exported 3 PDFs to “Work”.' });
  });

  it('warns about notes that failed and images left out', () => {
    expect(
      summarizePdfExport({ result, failedNotes: 1, missingImages: 2 })
    ).toEqual({
      tone: 'warning',
      message:
        'Exported 3 PDFs to “Work”. 1 note could not be exported as PDF. 2 images could not be found and were left out.'
    });
  });

  it('is an error when every note failed', () => {
    expect(
      summarizePdfExport({
        result: { ...result, notesWritten: 0 },
        failedNotes: 2,
        missingImages: 0
      })
    ).toEqual({
      tone: 'error',
      message:
        'Exported 0 PDFs to “Work”. 2 notes could not be exported as PDF.'
    });
  });

  it('shows progress while exporting', () => {
    expect(pdfProgressNotice(2, 5)).toEqual({
      tone: 'progress',
      message: 'Exporting PDF 2 of 5…'
    });
  });
});
