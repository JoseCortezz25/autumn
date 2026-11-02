/**
 * Callout blocks: an Obsidian-style blockquote whose first line is a marker.
 *
 *   > [!callout blue lightbulb]
 *   > Body text, markdown allowed on the following quoted lines.
 *
 * The marker is `[!callout <color> <icon>]` and must be the whole first line.
 * Unknown or missing values fall back to the defaults (gray, info) per slot,
 * so a bare `[!callout]` is still a callout.
 */

export const CALLOUT_COLORS = {
  gray: 'gray',
  blue: 'blue',
  green: 'green',
  yellow: 'yellow',
  pink: 'pink',
  purple: 'purple'
} as const;

export type CalloutColor = (typeof CALLOUT_COLORS)[keyof typeof CALLOUT_COLORS];

export const CALLOUT_ICONS = {
  lightbulb: 'lightbulb',
  warning: 'warning',
  info: 'info',
  check: 'check',
  star: 'star',
  pin: 'pin'
} as const;

export type CalloutIcon = (typeof CALLOUT_ICONS)[keyof typeof CALLOUT_ICONS];

/** Menu order. */
export const CALLOUT_COLOR_ORDER: ReadonlyArray<CalloutColor> =
  Object.values(CALLOUT_COLORS);

/** Menu order. */
export const CALLOUT_ICON_ORDER: ReadonlyArray<CalloutIcon> =
  Object.values(CALLOUT_ICONS);

export const DEFAULT_CALLOUT_COLOR: CalloutColor = CALLOUT_COLORS.gray;
export const DEFAULT_CALLOUT_ICON: CalloutIcon = CALLOUT_ICONS.info;

export interface CalloutMarker {
  color: CalloutColor;
  icon: CalloutIcon;
}

/**
 * Whole line: optional quote prefix (`>` plus one optional space), the
 * `[!callout` keyword, up to two whitespace-separated values, and `]`.
 * Group 1 is the quote prefix, group 2 the raw values.
 */
const MARKER_PATTERN =
  /^([ \t]*>[ \t]?)\[!callout((?:[ \t]+[^\s\]]+)*)[ \t]*\][ \t]*$/i;

function isCalloutColor(value: string): value is CalloutColor {
  return (CALLOUT_COLOR_ORDER as ReadonlyArray<string>).includes(value);
}

function isCalloutIcon(value: string): value is CalloutIcon {
  return (CALLOUT_ICON_ORDER as ReadonlyArray<string>).includes(value);
}

/**
 * The marker a line holds, or `null` when the line is not a callout marker.
 * Unknown values fall back to the defaults slot by slot.
 */
export function parseCalloutMarker(line: string): CalloutMarker | null {
  const match = MARKER_PATTERN.exec(line);
  if (!match) {
    return null;
  }
  const values = match[2]
    .trim()
    .split(/[ \t]+/)
    .filter(value => value !== '')
    .map(value => value.toLowerCase());
  const [color = '', icon = ''] = values;
  return {
    color: isCalloutColor(color) ? color : DEFAULT_CALLOUT_COLOR,
    icon: isCalloutIcon(icon) ? icon : DEFAULT_CALLOUT_ICON
  };
}

/** The canonical marker text, e.g. `[!callout blue lightbulb]`. */
export function serializeCalloutMarker(marker: CalloutMarker): string {
  return `[!callout ${marker.color} ${marker.icon}]`;
}

/**
 * Replaces the first line of `source` with the serialized marker and keeps
 * every other line as it is. Returns `source` unchanged when its first line
 * is not a callout marker.
 */
export function replaceCalloutMarkerLine(
  source: string,
  marker: CalloutMarker
): string {
  const newline = source.indexOf('\n');
  const first = newline === -1 ? source : source.slice(0, newline);
  const rest = newline === -1 ? '' : source.slice(newline);
  const match = MARKER_PATTERN.exec(first);
  if (!match) {
    return source;
  }
  return `${match[1]}${serializeCalloutMarker(marker)}${rest}`;
}

const QUOTE_PREFIX = /^[ \t]*>[ \t]?/;

/**
 * Body of a callout source: the marker line dropped (when present) and the
 * leading `> ` stripped from every other line.
 */
export function calloutBodyText(source: string): string {
  const lines = source.split('\n');
  const body =
    parseCalloutMarker(lines[0] ?? '') !== null ? lines.slice(1) : lines;
  return body.map(line => line.replace(QUOTE_PREFIX, '')).join('\n');
}
