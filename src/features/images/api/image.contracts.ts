/** Wire contracts mirroring `src-tauri/src/features/images/dto.rs`. */

export interface ImageDto {
  id: string;
  mime: string;
  size: number;
  createdAt: number;
}

/** Headers read by the `add_image` command (body = raw image bytes). */
export const IMAGE_HEADERS = {
  mime: 'x-autumn-image-mime',
  noteId: 'x-autumn-note-id'
} as const;
