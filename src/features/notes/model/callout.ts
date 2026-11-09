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

/** The six line icons a callout used before the emoji picker existed. */
export type CalloutLegacyIcon =
  (typeof CALLOUT_ICONS)[keyof typeof CALLOUT_ICONS];

/**
 * The emoji each legacy token now draws. A marker written before the picker
 * existed names a concept, not a drawing, so it keeps its meaning and picks up
 * the artwork the rest of the callouts use.
 */
export const CALLOUT_LEGACY_ICON_ALIASES: Readonly<
  Record<CalloutLegacyIcon, string>
> = {
  lightbulb: 'light-bulb',
  warning: 'warning',
  info: 'information',
  check: 'check-mark',
  star: 'star',
  pin: 'pushpin'
};

/**
 * A callout icon: one of the legacy line icons, a name from the emoji catalog
 * (`light-bulb`), or a literal emoji character typed by hand. The model stores
 * the token as written; rendering decides how to draw it.
 */
export type CalloutIcon = string;

/** Menu order. */
export const CALLOUT_COLOR_ORDER: ReadonlyArray<CalloutColor> =
  Object.values(CALLOUT_COLORS);

/** Menu order of the legacy line icons. */
export const CALLOUT_ICON_ORDER: ReadonlyArray<CalloutLegacyIcon> =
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

/** Whether the token is one of the six line icons a callout used before. */
export function isLegacyCalloutIcon(
  value: CalloutIcon
): value is CalloutLegacyIcon {
  return (CALLOUT_ICON_ORDER as ReadonlyArray<string>).includes(value);
}

/**
 * The catalog name a marker token draws as: a legacy token resolves to its
 * emoji, anything else passes through.
 */
export function resolveCalloutIconName(icon: CalloutIcon): string {
  return isLegacyCalloutIcon(icon) ? CALLOUT_LEGACY_ICON_ALIASES[icon] : icon;
}

/** Catalog names are kebab-case; a literal emoji is any non-printable-ASCII token. */
const ICON_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const NON_ASCII = /[^\u0020-\u007e]/;

/** Whether the token is a literal emoji typed into the source. */
export function isLiteralEmojiToken(value: string): boolean {
  return NON_ASCII.test(value);
}

/**
 * Keeps the icon token as written when it is either a catalog name or a
 * literal emoji, so a hand-edited marker never leaves the header without an
 * icon.
 */
function normalizeIconToken(value: string): CalloutIcon {
  if (value === '') {
    return DEFAULT_CALLOUT_ICON;
  }
  return ICON_NAME_PATTERN.test(value) || NON_ASCII.test(value)
    ? value
    : DEFAULT_CALLOUT_ICON;
}

/**
 * The marker a line holds, or `null` when the line is not a callout marker.
 * An unknown color falls back to the default; an icon keeps the token it was
 * written with.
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
    icon: normalizeIconToken(icon)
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
