/** The only image type every platform clipboard accepts from the webview. */
export const CLIPBOARD_IMAGE_TYPE = 'image/png';

/** `blob` as PNG: PNG passes through, other formats are redrawn on a canvas. */
export async function toPngBlob(blob: Blob): Promise<Blob> {
  if (blob.type === CLIPBOARD_IMAGE_TYPE) {
    return blob;
  }
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Canvas 2D is unavailable.');
    }
    context.drawImage(bitmap, 0, 0);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        png => (png ? resolve(png) : reject(new Error('PNG encoding failed.'))),
        CLIPBOARD_IMAGE_TYPE
      );
    });
  } finally {
    bitmap.close();
  }
}

/**
 * Writes an image to the clipboard. Call it synchronously from the click:
 * the clipboard write starts at once with a pending PNG, so the webview
 * keeps the user gesture while the bytes are still loading.
 */
export function writeImageToClipboard(image: Promise<Blob>): Promise<void> {
  const clipboard = navigator.clipboard as Clipboard | undefined;
  if (clipboard === undefined || typeof ClipboardItem === 'undefined') {
    return Promise.reject(new Error('The clipboard is unavailable.'));
  }
  return clipboard.write([
    new ClipboardItem({ [CLIPBOARD_IMAGE_TYPE]: image.then(toPngBlob) })
  ]);
}
