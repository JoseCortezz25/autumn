/**
 * Read model of app-managed images stored as BLOBs in SQLite (contract §5).
 * Images are read-only through MCP and never resolved from arbitrary paths.
 */
import { AppError } from '../../shared/app-error';
import { parseUuid } from '../../shared/text-rules';

export type ImageId = string & { readonly brand: 'ImageId' };

export interface ImageSummary {
  id: ImageId;
  noteId: string | null;
  mime: string;
  size: number;
  createdAt: number;
}

export interface ImageAsset extends ImageSummary {
  bytes: Uint8Array;
}

export function parseImageId(raw: string): ImageId {
  const id = parseUuid(raw);
  if (id === null) {
    throw AppError.validation('The image id is not valid.');
  }
  return id as ImageId;
}
