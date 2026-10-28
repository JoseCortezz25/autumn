import type { ImageRejection } from './model/image-limits';

export const imageMessages = {
  rejections: {
    unsupportedType: 'Only PNG, JPEG, GIF, and WebP images can be added.',
    tooLarge: 'Images must be 10 MB or smaller.',
    empty: 'The image file is empty.'
  } satisfies Record<ImageRejection, string>,
  uploadFailed: 'The image could not be added.'
} as const;
