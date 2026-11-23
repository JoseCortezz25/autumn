/**
 * Formats of stored images (the app accepts PNG, JPEG, GIF and WebP). PDFs
 * embed only PNG and JPEG, so GIF and WebP are redrawn as PNG first.
 */
export const IMAGE_FORMATS = {
  png: 'png',
  jpeg: 'jpeg',
  gif: 'gif',
  webp: 'webp'
} as const;

export type ImageFormat = (typeof IMAGE_FORMATS)[keyof typeof IMAGE_FORMATS];

export const IMAGE_FORMAT_MIME: Readonly<Record<ImageFormat, string>> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp'
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];

function startsWith(bytes: Uint8Array, signature: ReadonlyArray<number>) {
  return signature.every((byte, index) => bytes[index] === byte);
}

function asciiAt(bytes: Uint8Array, from: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(from, from + length));
}

/** Format of an image from its file signature, or `null` when unknown. */
export function detectImageFormat(bytes: Uint8Array): ImageFormat | null {
  if (startsWith(bytes, PNG_SIGNATURE)) {
    return IMAGE_FORMATS.png;
  }
  if (startsWith(bytes, JPEG_SIGNATURE)) {
    return IMAGE_FORMATS.jpeg;
  }
  const gif = asciiAt(bytes, 0, 6);
  if (gif === 'GIF87a' || gif === 'GIF89a') {
    return IMAGE_FORMATS.gif;
  }
  if (asciiAt(bytes, 0, 4) === 'RIFF' && asciiAt(bytes, 8, 4) === 'WEBP') {
    return IMAGE_FORMATS.webp;
  }
  return null;
}

/** Whether a PDF can embed the format as is. */
export function isPdfEmbeddable(format: ImageFormat): boolean {
  return format === IMAGE_FORMATS.png || format === IMAGE_FORMATS.jpeg;
}
