/** Client-side mirror of the image contract (docs/contracts/notes-contract.md). Rust re-validates. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp'
] as const;

export type AllowedImageMime = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

export const IMAGE_REJECTIONS = {
  unsupportedType: 'unsupportedType',
  tooLarge: 'tooLarge',
  empty: 'empty'
} as const;

export type ImageRejection =
  (typeof IMAGE_REJECTIONS)[keyof typeof IMAGE_REJECTIONS];

export function isAllowedImageMime(mime: string): mime is AllowedImageMime {
  return (ALLOWED_IMAGE_MIME_TYPES as ReadonlyArray<string>).includes(mime);
}

export function validateImageFile(file: {
  type: string;
  size: number;
}): ImageRejection | null {
  if (!isAllowedImageMime(file.type)) {
    return IMAGE_REJECTIONS.unsupportedType;
  }
  if (file.size === 0) {
    return IMAGE_REJECTIONS.empty;
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return IMAGE_REJECTIONS.tooLarge;
  }
  return null;
}
