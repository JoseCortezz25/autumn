import { faviconUrlOf, getLinkPreview } from '../api/link-preview-client';
import { createLinkPreviewCache } from '../model/link-preview-cache';
import type {
  LinkPreview,
  LinkPreviewSource
} from '../model/link-preview-cache';

async function fetchLinkPreview(url: string): Promise<LinkPreview> {
  const dto = await getLinkPreview(url);
  return {
    title: dto.title,
    faviconUrl: dto.faviconId === null ? null : faviconUrlOf(dto.faviconId)
  };
}

let sharedPreviews: LinkPreviewSource | null = null;

/**
 * The window's link preview cache, shared by every note (a URL is fetched
 * once per session, whichever note shows it). Passed to the editor, whose
 * link chips ask for the URLs of the open note.
 */
export function useLinkPreviews(): LinkPreviewSource {
  sharedPreviews ??= createLinkPreviewCache(fetchLinkPreview);
  return sharedPreviews;
}
