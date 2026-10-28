import { describe, expect, it } from 'vitest';
import { summarizeExport } from './export-summary';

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
