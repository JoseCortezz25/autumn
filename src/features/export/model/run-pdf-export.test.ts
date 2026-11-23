import { describe, expect, it, vi } from 'vitest';
import { runPdfExport } from './run-pdf-export';
import type { PdfExportSteps } from './run-pdf-export';
import type {
  ExportResultDto,
  PdfExportSessionDto
} from '../api/export.contracts';

const SESSION: PdfExportSessionDto = {
  sessionId: 'session',
  notes: [
    { noteId: 'a', title: 'A', content: '# A' },
    { noteId: 'b', title: 'B', content: '# B' },
    { noteId: 'c', title: 'C', content: '# C' }
  ]
};

function resultOf(notesWritten: number): ExportResultDto {
  return {
    outcome: 'completed',
    notesWritten,
    imagesWritten: 0,
    missingImages: 0,
    folderName: 'Work'
  };
}

function steps(overrides: Partial<PdfExportSteps> = {}): PdfExportSteps {
  return {
    begin: vi.fn(async () => SESSION),
    render: vi.fn(async () => ({
      bytes: new Uint8Array([1]),
      missingImages: 0
    })),
    write: vi.fn(async () => undefined),
    finish: vi.fn(async () => resultOf(3)),
    onProgress: vi.fn(),
    ...overrides
  };
}

describe('runPdfExport', () => {
  it('does nothing else when the folder picker is dismissed', async () => {
    const flow = steps({ begin: vi.fn(async () => null) });
    await expect(runPdfExport(flow)).resolves.toBeNull();
    expect(flow.render).not.toHaveBeenCalled();
    expect(flow.finish).not.toHaveBeenCalled();
  });

  it('renders and writes each note in order, reporting progress', async () => {
    const order: string[] = [];
    const flow = steps({
      render: vi.fn(async note => {
        order.push(`render:${note.noteId}`);
        return { bytes: new Uint8Array([2]), missingImages: 1 };
      }),
      write: vi.fn(async (_session, noteId) => {
        order.push(`write:${noteId}`);
      })
    });

    const outcome = await runPdfExport(flow);

    expect(order).toEqual([
      'render:a',
      'write:a',
      'render:b',
      'write:b',
      'render:c',
      'write:c'
    ]);
    expect(flow.write).toHaveBeenCalledWith(
      'session',
      'a',
      new Uint8Array([2])
    );
    expect(flow.onProgress).toHaveBeenNthCalledWith(1, 1, 3);
    expect(flow.onProgress).toHaveBeenNthCalledWith(3, 3, 3);
    expect(flow.finish).toHaveBeenCalledWith('session');
    expect(outcome).toEqual({
      result: resultOf(3),
      failedNotes: 0,
      missingImages: 3
    });
  });

  it('keeps exporting the other notes when one fails', async () => {
    const flow = steps({
      render: vi.fn(async note => {
        if (note.noteId === 'a') {
          throw new Error('render failed');
        }
        return { bytes: new Uint8Array([1]), missingImages: 0 };
      }),
      write: vi.fn(async (_session, noteId) => {
        if (noteId === 'c') {
          throw new Error('disk full');
        }
      }),
      finish: vi.fn(async () => resultOf(1))
    });

    const outcome = await runPdfExport(flow);

    expect(flow.write).toHaveBeenCalledTimes(2);
    expect(outcome).toEqual({
      result: resultOf(1),
      failedNotes: 2,
      missingImages: 0
    });
  });

  it('fails as a whole only when the export cannot start or finish', async () => {
    await expect(
      runPdfExport(
        steps({ begin: vi.fn(async () => Promise.reject(new Error('x'))) })
      )
    ).rejects.toThrow('x');
    await expect(
      runPdfExport(
        steps({ finish: vi.fn(async () => Promise.reject(new Error('y'))) })
      )
    ).rejects.toThrow('y');
  });
});
