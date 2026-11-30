/** Wire contracts mirroring `src-tauri/src/features/link_previews/dto.rs`. */

export interface GetLinkPreviewRequest {
  /** An `http`/`https` URL as written in the note. */
  url: string;
}

export interface LinkPreviewDto {
  /** The page title; `null` when unknown (the chip derives a name). */
  title: string | null;
  /** Content id of the cached favicon (64 lowercase hex characters). */
  faviconId: string | null;
  /** The URL after redirects. */
  finalUrl: string;
}

/** URI scheme serving cached favicons (`link_previews/protocol.rs`). */
export const NOTACION_FAVICON_SCHEME = 'notacion-favicon';
