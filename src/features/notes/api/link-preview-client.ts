import { ipcInvoke, toCustomSchemeUrl } from '@/shared/ipc/client';
import { NOTACION_FAVICON_SCHEME } from './link-preview.contracts';
import type {
  GetLinkPreviewRequest,
  LinkPreviewDto
} from './link-preview.contracts';

/**
 * The title and favicon of a link written in a note. Rust fetches the page
 * once (then caches it) under its own URL and address policy; an
 * unreachable page gives an empty preview, a local or invalid URL rejects.
 */
export function getLinkPreview(url: string): Promise<LinkPreviewDto> {
  const request: GetLinkPreviewRequest = { url };
  return ipcInvoke<LinkPreviewDto>('get_link_preview', { request });
}

const FAVICON_ID = /^[0-9a-f]{64}$/;

/** Loadable URL of a cached favicon, or `null` for a malformed id. */
export function faviconUrlOf(faviconId: string): string | null {
  return FAVICON_ID.test(faviconId)
    ? toCustomSchemeUrl(NOTACION_FAVICON_SCHEME, faviconId)
    : null;
}
