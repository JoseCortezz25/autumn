import { AppError } from '../../shared/app-error';
import { MAX_SEARCH_RESULTS } from '../../shared/contract';
import { parseNoteId } from '../notes/note-domain';
import type { ImageAsset } from './image-domain';
import { parseImageId } from './image-domain';
import type { ImageListPage, ImageRepository } from './image-repository';

export interface ListImagesInput {
  noteId?: string;
  limit?: number;
  offset?: number;
}

export function listImages(
  repository: ImageRepository,
  input: ListImagesInput = {}
): ImageListPage {
  const noteId =
    input.noteId !== undefined ? parseNoteId(input.noteId) : undefined;
  const limit = input.limit;
  if (
    limit !== undefined &&
    (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_SEARCH_RESULTS)
  ) {
    throw AppError.validation(
      `The limit must be an integer from 1 to ${MAX_SEARCH_RESULTS}.`
    );
  }
  const offset = input.offset ?? 0;
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw AppError.validation('The offset must be a non-negative integer.');
  }
  return repository.list({ noteId, limit, offset });
}

export function getImage(
  repository: ImageRepository,
  imageId: string
): ImageAsset {
  const image = repository.get(parseImageId(imageId));
  if (image === null) {
    throw AppError.notFound('The image does not exist.');
  }
  return image;
}
