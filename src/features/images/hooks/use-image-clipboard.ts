import { readImage } from '../api/image-client';
import { writeImageToClipboard } from '../model/image-clipboard';

export interface ImageClipboard {
  /**
   * Copies a stored image to the clipboard as PNG. Call it synchronously
   * from the click that asked for it (the clipboard needs the user gesture).
   */
  copyImage: (imageId: string) => Promise<void>;
}

export function useImageClipboard(): ImageClipboard {
  function copyImage(imageId: string): Promise<void> {
    return writeImageToClipboard(readImage(imageId));
  }

  return { copyImage };
}
