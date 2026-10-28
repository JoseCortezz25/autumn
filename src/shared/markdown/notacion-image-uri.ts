/**
 * Contract for images inside note Markdown: `![alt](notacion-image://<uuid>)`.
 * Shared by the editor (inserting) and the renderer (resolving). See
 * docs/contracts/notes-contract.md.
 */
export const NOTACION_IMAGE_SCHEME = 'notacion-image';
const PREFIX = `${NOTACION_IMAGE_SCHEME}://`;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function buildImageUri(imageId: string): string {
  return `${PREFIX}${imageId}`;
}

/** Returns the image id for a well-formed `notacion-image://<uuid>` URI, else `null`. */
export function parseImageUri(uri: string): string | null {
  if (!uri.toLowerCase().startsWith(PREFIX)) {
    return null;
  }
  const id = uri.slice(PREFIX.length).replace(/\/+$/, '');
  return UUID_PATTERN.test(id) ? id.toLowerCase() : null;
}

/** Markdown snippet for an image; brackets in alt text are stripped. */
export function buildImageMarkdown(imageId: string, altText = ''): string {
  const safeAlt = altText.replace(/[[\]\n\r]/g, ' ').trim();
  return `![${safeAlt}](${buildImageUri(imageId)})`;
}
