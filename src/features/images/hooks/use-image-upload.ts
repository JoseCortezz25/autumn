import { addImage } from '../api/image-client';
import { validateImageFile } from '../model/image-limits';
import { imageMessages } from '../messages';
import { toAppError } from '@/shared/ipc/app-error';
import { ERROR_CODES } from '@/shared/ipc/contracts';

export interface ImageUpload {
  /** Stores files in order; rejects with a user-facing `Error` on the first failure. */
  uploadImages: (files: File[], noteId: string | null) => Promise<string[]>;
}

export function useImageUpload(): ImageUpload {
  async function uploadImages(
    files: File[],
    noteId: string | null
  ): Promise<string[]> {
    for (const file of files) {
      const rejection = validateImageFile(file);
      if (rejection) {
        throw new Error(imageMessages.rejections[rejection]);
      }
    }
    const imageIds: string[] = [];
    for (const file of files) {
      try {
        imageIds.push((await addImage(file, noteId)).id);
      } catch (error: unknown) {
        const appError = toAppError(error);
        throw new Error(
          appError.code === ERROR_CODES.validationFailed
            ? appError.message
            : imageMessages.uploadFailed
        );
      }
    }
    return imageIds;
  }

  return { uploadImages };
}
