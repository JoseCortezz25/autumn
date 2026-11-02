/** Per-type reading and writing of row values (mirrors the Rust validation). */

export const COLUMN_TYPES = {
  text: 'text',
  number: 'number',
  select: 'select',
  checkbox: 'checkbox',
  date: 'date'
} as const;

export type ColumnType = (typeof COLUMN_TYPES)[keyof typeof COLUMN_TYPES];

export const COLUMN_TYPE_ORDER: ReadonlyArray<ColumnType> = [
  COLUMN_TYPES.text,
  COLUMN_TYPES.number,
  COLUMN_TYPES.select,
  COLUMN_TYPES.checkbox,
  COLUMN_TYPES.date
];

export function isColumnType(value: string): value is ColumnType {
  return (COLUMN_TYPE_ORDER as ReadonlyArray<string>).includes(value);
}

/** Longest text value the backend accepts. */
export const MAX_TEXT_VALUE_CHARS = 1000;

export type CellInput =
  | { kind: 'value'; value: string | number | boolean | null }
  | { kind: 'invalid' };

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function isCalendarDate(text: string): boolean {
  const match = DATE_PATTERN.exec(text);
  if (!match) {
    return false;
  }
  const [year, month, day] = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3])
  ];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * Parses text typed into a cell. An empty entry clears the value (`null`).
 * `select` values must be one of `options`.
 */
export function parseCellInput(
  type: ColumnType,
  text: string,
  options: ReadonlyArray<string> = []
): CellInput {
  const trimmed = text.trim();
  switch (type) {
    case COLUMN_TYPES.text:
      if (text.length > MAX_TEXT_VALUE_CHARS) {
        return { kind: 'invalid' };
      }
      return { kind: 'value', value: text === '' ? null : text };
    case COLUMN_TYPES.number: {
      if (trimmed === '') {
        return { kind: 'value', value: null };
      }
      const parsed = Number(trimmed);
      return Number.isFinite(parsed)
        ? { kind: 'value', value: parsed }
        : { kind: 'invalid' };
    }
    case COLUMN_TYPES.date:
      if (trimmed === '') {
        return { kind: 'value', value: null };
      }
      return isCalendarDate(trimmed)
        ? { kind: 'value', value: trimmed }
        : { kind: 'invalid' };
    case COLUMN_TYPES.select:
      if (trimmed === '') {
        return { kind: 'value', value: null };
      }
      return options.includes(trimmed)
        ? { kind: 'value', value: trimmed }
        : { kind: 'invalid' };
    case COLUMN_TYPES.checkbox:
      return { kind: 'invalid' };
  }
}

/** Text shown in an editable cell for a stored value ('' when none). */
export function cellText(raw: unknown): string {
  if (typeof raw === 'string' || typeof raw === 'number') {
    return String(raw);
  }
  return '';
}

/** Checked state of a checkbox cell. */
export function isChecked(raw: unknown): boolean {
  return raw === true;
}

/** Parses an options field typed as comma-separated text. */
export function parseOptionList(text: string): string[] {
  const seen = new Set<string>();
  const options: string[] = [];
  for (const part of text.split(',')) {
    const option = part.trim();
    if (option !== '' && !seen.has(option)) {
      seen.add(option);
      options.push(option);
    }
  }
  return options;
}
