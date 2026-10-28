/** Canvas colours resolved from the theme's `--graph-*` CSS custom properties. */
export interface GraphTheme {
  groups: string[];
  node: string;
  ghost: string;
  link: string;
  linkDim: string;
  linkActive: string;
  label: string;
  halo: string;
  fontFamily: string;
}

/** Number of `--graph-group-N` tokens defined per theme in `tokens.css`. */
export const GRAPH_GROUP_COLOR_COUNT = 8;

/**
 * Stable palette slot for a group: FNV-1a hash of its id, so a group keeps its
 * colour when other groups are added, renamed, or reordered.
 */
export function groupColorIndex(
  groupId: string,
  paletteSize = GRAPH_GROUP_COLOR_COUNT
): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < groupId.length; index += 1) {
    hash ^= groupId.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % paletteSize;
}

/** Node radius in graph units: grows with the square root of the degree. */
export function nodeRadius(degree: number): number {
  return Math.min(4 + Math.sqrt(degree) * 2.2, 16);
}

/** Labels appear once zoomed in enough (or for hovered / highlighted nodes). */
export const LABEL_ZOOM_THRESHOLD = 1.25;
