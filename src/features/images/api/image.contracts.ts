/** Wire contracts mirroring `src-tauri/src/features/images/dto.rs`. */

export interface ImageDto {
  id: string;
  mime: string;
  size: number;
  createdAt: number;
}

/** Headers read by the `add_image` command (body = raw image bytes). */
export const IMAGE_HEADERS = {
  mime: 'x-notacion-image-mime',
  noteId: 'x-notacion-note-id'
} as const;
