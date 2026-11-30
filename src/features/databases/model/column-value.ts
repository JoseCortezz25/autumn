/** Per-type reading and writing of row values (mirrors the Rust validation). */

export const COLUMN_TYPES = {
  text: 'text',
  number: 'number',
  select: 'select',
  checkbox: 'checkbox',
  date: 'date',
  url: 'url',
  email: 'email',
  phone: 'phone',
  createdTime: 'created_time',
  lastEditedTime: 'last_edited_time'
} as const;

export type ColumnType = (typeof COLUMN_TYPES)[keyof typeof COLUMN_TYPES];

/** Display order: the "Add property" grid reads it two per row. */
export const COLUMN_TYPE_ORDER: ReadonlyArray<ColumnType> = [
  COLUMN_TYPES.text,
  COLUMN_TYPES.number,
  COLUMN_TYPES.select,
  COLUMN_TYPES.date,
  COLUMN_TYPES.checkbox,
  COLUMN_TYPES.url,
  COLUMN_TYPES.phone,
  COLUMN_TYPES.email,
  COLUMN_TYPES.createdTime,
  COLUMN_TYPES.lastEditedTime
];

export function isColumnType(value: string): value is ColumnType {
  return (COLUMN_TYPE_ORDER as ReadonlyArray<string>).includes(value);
}

/** Types whose value is the row's `createdAt` / `updatedAt` (read-only). */
export function isComputedColumnType(type: string): boolean {
  return (
    type === COLUMN_TYPES.createdTime || type === COLUMN_TYPES.lastEditedTime
  );
}

/**
 * Known, stored types whose cells can be edited. A type a newer build wrote
 * (unknown here) is shown read-only.
 */
export function isEditableColumnType(type: string): type is ColumnType {
  return isColumnType(type) && !isComputedColumnType(type);
}

/** Longest text value the backend accepts (also for url, email and phone). */
export const MAX_TEXT_VALUE_CHARS = 1000;

export type CellInput =
  | { kind: 'value'; value: string | number | boolean | null }
  | { kind: 'invalid' };

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
/** White space or control characters, like Rust `is_whitespace` / `is_control`. */
const SPACE_OR_CONTROL = /[\p{White_Space}\p{Cc}]/u;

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

/** Absolute http(s) URL with a host and no spaces (contract §10.3). */
export function isUrlValue(text: string): boolean {
  if (SPACE_OR_CONTROL.test(text)) {
    return false;
  }
  const separator = text.indexOf('://');
  if (separator === -1) {
    return false;
  }
  const scheme = text.slice(0, separator).toLowerCase();
  const authority = text.slice(separator + 3).split(/[/?#]/)[0] ?? '';
  return (scheme === 'http' || scheme === 'https') && authority !== '';
}

/** Simple `local@domain.tld` (contract §10.3). */
export function isEmailValue(text: string): boolean {
  if (SPACE_OR_CONTROL.test(text)) {
    return false;
  }
  const at = text.indexOf('@');
  if (at === -1) {
    return false;
  }
  const local = text.slice(0, at);
  const domain = text.slice(at + 1);
  return (
    local !== '' &&
    !domain.includes('@') &&
    domain.includes('.') &&
    domain.split('.').every(label => label !== '')
  );
}

/** Digits plus `+ - ( ) .` and spaces, with at least one digit (contract §10.3). */
export function isPhoneValue(text: string): boolean {
  return /[0-9]/.test(text) && /^[0-9+\-(). ]+$/.test(text);
}

function formattedText(
  text: string,
  isValid: (value: string) => boolean
): CellInput {
  const trimmed = text.trim();
  if (trimmed === '') {
    return { kind: 'value', value: null };
  }
  if ([...trimmed].length > MAX_TEXT_VALUE_CHARS || !isValid(trimmed)) {
    return { kind: 'invalid' };
  }
  return { kind: 'value', value: trimmed };
}

/**
 * Parses text typed into a cell. An empty entry clears the value (`null`).
 * `select` values must be one of `options`. Computed and checkbox cells are
 * never typed into, so they are always `invalid` here.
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
    case COLUMN_TYPES.url:
      return formattedText(text, isUrlValue);
    case COLUMN_TYPES.email:
      return formattedText(text, isEmailValue);
    case COLUMN_TYPES.phone:
      return formattedText(text, isPhoneValue);
    case COLUMN_TYPES.checkbox:
    case COLUMN_TYPES.createdTime:
    case COLUMN_TYPES.lastEditedTime:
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
