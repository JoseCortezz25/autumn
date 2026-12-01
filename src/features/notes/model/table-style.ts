import {
  HIGHLIGHT_COLOR_ORDER,
  isHighlightColor
} from '../editor/highlight-syntax';
import type { HighlightColor } from '../editor/highlight-syntax';

/**
 * A table's style (header row, header column, row and column tints), stored
 * in the note as an HTML comment right above a GFM table, like its widths
 * comment (`table-widths.ts`); the two can sit together in either order:
 *
 * ```
 * <!-- table-style: header-row=off header-column=on row-colors=2:blue,4:red column-colors=0:gray -->
 * | Name | Status |
 * | --- | --- |
 * ```
 *
 * Grammar: `<!--`, optional spaces, `table-style:`, then one or more
 * settings separated by spaces, optional spaces, `-->`, alone on its line
 * and starting it. A setting is `header-row=on|off`, `header-column=on|off`,
 * `row-colors=<tints>` or `column-colors=<tints>`, each at most once and in
 * any order; `<tints>` is a comma-separated list of `index:color` (at least
 * one), each index at most once. An index is the table's row (0: the first
 * row, the one GFM writes as the header) or column, 0 to 9999; a color is
 * one of the highlight palette's names (`yellow`, `orange`, `red`, `pink`,
 * `purple`, `blue`, `teal`, `green`, `gray`).
 *
 * Read leniently: spaces or tabs around `=`, `,` and `:`, any letter case,
 * and indices past the table's rows or columns (ignored, like extra width
 * tokens). Anything else (an unknown setting or color, a repeated setting
 * or index, no settings) makes the line an ordinary comment.
 *
 * Defaults (written as no comment at all): header row on, header column
 * off, no tints. The app writes the settings that differ from them, in the
 * order above, indices ascending. Pure: no DOM.
 */

/** A row's or column's background tint: one of the highlight palette's colors. */
export type TableTint = HighlightColor;

/** The tints a row or column can take, in menu order. */
export const TABLE_TINT_ORDER: ReadonlyArray<TableTint> = HIGHLIGHT_COLOR_ORDER;

export function isTableTint(value: unknown): value is TableTint {
  return typeof value === 'string' && isHighlightColor(value);
}

/** The tint of one row or column (`index` counts from 0). */
export interface TableTintEntry {
  index: number;
  color: TableTint;
}

export interface TableStyle {
  /** The first row shows as a header (it is always written as GFM's header). */
  headerRow: boolean;
  /** The first column shows as a header. */
  headerColumn: boolean;
  /** Tinted rows, ascending by index. */
  rowTints: TableTintEntry[];
  /** Tinted columns, ascending by index. */
  columnTints: TableTintEntry[];
}

export const DEFAULT_TABLE_STYLE: TableStyle = {
  headerRow: true,
  headerColumn: false,
  rowTints: [],
  columnTints: []
};

const STYLE_COMMENT = /^<!--[ \t]*table-style:[ \t]*([^\n]*?)[ \t]*-->[ \t]*$/i;

const SETTING_KEYS = {
  headerRow: 'header-row',
  headerColumn: 'header-column',
  rowTints: 'row-colors',
  columnTints: 'column-colors'
} as const;

const SWITCH_VALUES = { on: 'on', off: 'off' } as const;

const TINT_ENTRY = /^(0|[1-9]\d{0,3}):([a-z]+)$/;

function parseSwitch(value: string): boolean | null {
  if (value === SWITCH_VALUES.on) {
    return true;
  }
  return value === SWITCH_VALUES.off ? false : null;
}

function parseTints(value: string): TableTintEntry[] | null {
  const entries: TableTintEntry[] = [];
  const seen = new Set<number>();
  for (const part of value.split(',')) {
    const match = TINT_ENTRY.exec(part);
    const color = match?.[2];
    if (!match || !isTableTint(color)) {
      return null;
    }
    const index = Number(match[1]);
    if (seen.has(index)) {
      return null;
    }
    seen.add(index);
    entries.push({ index, color });
  }
  return entries.sort((left, right) => left.index - right.index);
}

/**
 * The style a `<!-- table-style: … -->` line holds (indices as written,
 * even past the table's size: see `fitTableStyle`), or `null` when `line`
 * is not a valid style comment.
 */
export function parseTableStyleComment(line: string): TableStyle | null {
  const match = STYLE_COMMENT.exec(line);
  const body = (match?.[1] ?? '')
    .toLowerCase()
    .replace(/[ \t]*([=,:])[ \t]*/g, '$1')
    .trim();
  if (body === '') {
    return null;
  }
  const style: TableStyle = { ...DEFAULT_TABLE_STYLE };
  const seen = new Set<string>();
  for (const setting of body.split(/[ \t]+/)) {
    const separator = setting.indexOf('=');
    const key = separator === -1 ? setting : setting.slice(0, separator);
    const value = separator === -1 ? '' : setting.slice(separator + 1);
    if (seen.has(key) || value === '') {
      return null;
    }
    seen.add(key);
    if (key === SETTING_KEYS.headerRow || key === SETTING_KEYS.headerColumn) {
      const isOn = parseSwitch(value);
      if (isOn === null) {
        return null;
      }
      if (key === SETTING_KEYS.headerRow) {
        style.headerRow = isOn;
      } else {
        style.headerColumn = isOn;
      }
    } else if (
      key === SETTING_KEYS.rowTints ||
      key === SETTING_KEYS.columnTints
    ) {
      const tints = parseTints(value);
      if (!tints) {
        return null;
      }
      if (key === SETTING_KEYS.rowTints) {
        style.rowTints = tints;
      } else {
        style.columnTints = tints;
      }
    } else {
      return null;
    }
  }
  return style;
}

/** `style` for a table of `rows` rows and `columns` columns: tints past them dropped. */
export function fitTableStyle(
  style: TableStyle,
  rows: number,
  columns: number
): TableStyle {
  return {
    ...style,
    rowTints: style.rowTints.filter(entry => entry.index < rows),
    columnTints: style.columnTints.filter(entry => entry.index < columns)
  };
}

/** Whether `style` tints a row or column a table of that size does not have. */
export function hasTintsOutside(
  style: TableStyle,
  rows: number,
  columns: number
): boolean {
  return (
    style.rowTints.some(entry => entry.index >= rows) ||
    style.columnTints.some(entry => entry.index >= columns)
  );
}

function sameTints(
  left: ReadonlyArray<TableTintEntry>,
  right: ReadonlyArray<TableTintEntry>
): boolean {
  return (
    left.length === right.length &&
    left.every(
      (entry, at) =>
        entry.index === right[at].index && entry.color === right[at].color
    )
  );
}

export function sameTableStyle(left: TableStyle, right: TableStyle): boolean {
  return (
    left.headerRow === right.headerRow &&
    left.headerColumn === right.headerColumn &&
    sameTints(left.rowTints, right.rowTints) &&
    sameTints(left.columnTints, right.columnTints)
  );
}

export function isDefaultTableStyle(style: TableStyle): boolean {
  return sameTableStyle(style, DEFAULT_TABLE_STYLE);
}

function formatTints(entries: ReadonlyArray<TableTintEntry>): string {
  return [...entries]
    .sort((left, right) => left.index - right.index)
    .map(entry => `${entry.index}:${entry.color}`)
    .join(',');
}

/** The style comment for `style` (`''` when it is the default). */
export function formatTableStyleComment(style: TableStyle): string {
  const settings: string[] = [];
  if (!style.headerRow) {
    settings.push(`${SETTING_KEYS.headerRow}=${SWITCH_VALUES.off}`);
  }
  if (style.headerColumn) {
    settings.push(`${SETTING_KEYS.headerColumn}=${SWITCH_VALUES.on}`);
  }
  if (style.rowTints.length > 0) {
    settings.push(`${SETTING_KEYS.rowTints}=${formatTints(style.rowTints)}`);
  }
  if (style.columnTints.length > 0) {
    settings.push(
      `${SETTING_KEYS.columnTints}=${formatTints(style.columnTints)}`
    );
  }
  return settings.length === 0
    ? ''
    : `<!-- table-style: ${settings.join(' ')} -->`;
}

/** One tint (or `null`) per row or column, from `entries` (`count` of them). */
export function tintsByIndex(
  entries: ReadonlyArray<TableTintEntry>,
  count: number
): Array<TableTint | null> {
  const tints: Array<TableTint | null> = Array.from(
    { length: count },
    () => null
  );
  for (const entry of entries) {
    if (entry.index < count) {
      tints[entry.index] = entry.color;
    }
  }
  return tints;
}

/** The entries of the tinted positions of `tints` (one per row or column). */
export function tintEntries(
  tints: ReadonlyArray<TableTint | null>
): TableTintEntry[] {
  return tints.flatMap((color, index) =>
    color === null ? [] : [{ index, color }]
  );
}

/**
 * The tint a cell shows: its row's, else its column's (a row tint wins
 * where a tinted row crosses a tinted column, as in Notion).
 */
export function cellTint(
  rowTint: TableTint | null,
  columnTint: TableTint | null
): TableTint | null {
  return rowTint ?? columnTint;
}
