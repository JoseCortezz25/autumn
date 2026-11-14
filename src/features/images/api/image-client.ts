import { ipcInvoke } from '@/shared/ipc/client';
import { IMAGE_HEADERS } from './image.contracts';
import type { ImageDto } from './image.contracts';

/** Sends the file as a raw binary IPC body (no JSON/base64 inflation). */
export async function addImage(
  file: Blob,
  noteId: string | null
): Promise<ImageDto> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const headers: Record<string, string> = { [IMAGE_HEADERS.mime]: file.type };
  if (noteId) {
    headers[IMAGE_HEADERS.noteId] = noteId;
  }
  return ipcInvoke<ImageDto>('add_image', bytes, { headers });
}

/** Raw bytes of a stored image (untyped Blob). */
export async function readImage(imageId: string): Promise<Blob> {
  const bytes = await ipcInvoke<ArrayBuffer>('read_image', { imageId });
  return new Blob([bytes]);
}
