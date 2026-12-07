import type { ColumnDto } from '../api/database.contracts';

/** Colors of select options, in menu order (contract §10.2). */
export const OPTION_COLORS = {
  default: 'default',
  gray: 'gray',
  orange: 'orange',
  yellow: 'yellow',
  green: 'green',
  teal: 'teal',
  blue: 'blue',
  purple: 'purple',
  pink: 'pink',
  red: 'red'
} as const;

export type OptionColor = (typeof OPTION_COLORS)[keyof typeof OPTION_COLORS];

/** Options one select column may hold (enforced by the core, contract §10.2). */
export const MAX_SELECT_OPTIONS = 50;

/** Characters one option name may hold (enforced by the core). */
export const MAX_OPTION_NAME_CHARS = 80;

export const OPTION_COLOR_ORDER: ReadonlyArray<OptionColor> =
  Object.values(OPTION_COLORS);

/** Colors a new option cycles through (every color but `default`). */
const NEW_OPTION_COLORS: ReadonlyArray<OptionColor> = OPTION_COLOR_ORDER.filter(
  color => color !== OPTION_COLORS.default
);

export function isOptionColor(raw: unknown): raw is OptionColor {
  return (
    typeof raw === 'string' &&
    (OPTION_COLOR_ORDER as ReadonlyArray<string>).includes(raw)
  );
}

/** One option of a select column as the UI shows it. */
export interface SelectOptionView {
  name: string;
  color: OptionColor;
}

/** The options of a select column with their colors (`default` when unknown). */
export function selectOptionsOf(column: ColumnDto): SelectOptionView[] {
  const colors = column.optionColors ?? {};
  return (column.options ?? []).map(name => {
    const color = Object.prototype.hasOwnProperty.call(colors, name)
      ? colors[name]
      : undefined;
    return {
      name,
      color: isOptionColor(color) ? color : OPTION_COLORS.default
    };
  });
}

/** Color of a new option: the next color after the ones already used. */
export function nextOptionColor(optionCount: number): OptionColor {
  return NEW_OPTION_COLORS[optionCount % NEW_OPTION_COLORS.length];
}

/**
 * Colors for `names` appended after `existingCount` options: the rotation of
 * `nextOptionColor`, so a bulk entry gets different colors, never `default`.
 */
export function rotatingOptionColors(
  names: ReadonlyArray<string>,
  existingCount = 0
): Record<string, OptionColor> {
  const colors: Record<string, OptionColor> = {};
  names.forEach((name, index) => {
    colors[name] = nextOptionColor(existingCount + index);
  });
  return colors;
}

/** Why a typed option name cannot be used. */
export const OPTION_NAME_PROBLEMS = {
  empty: 'empty',
  duplicate: 'duplicate',
  tooLong: 'tooLong',
  limit: 'limit'
} as const;

export type OptionNameProblem =
  (typeof OPTION_NAME_PROBLEMS)[keyof typeof OPTION_NAME_PROBLEMS];

export type OptionNameCheck =
  { ok: true; name: string } | { ok: false; problem: OptionNameProblem };

/**
 * Checks a name typed for a new option, or for renaming `renaming`: trimmed,
 * non-empty, at most `MAX_OPTION_NAME_CHARS`, not another option's name
 * (ignoring case and diacritics) and, for a new option, under the limit.
 */
export function checkOptionName(
  options: ReadonlyArray<SelectOptionView>,
  raw: string,
  renaming?: string
): OptionNameCheck {
  const name = raw.trim();
  if (name === '') {
    return { ok: false, problem: OPTION_NAME_PROBLEMS.empty };
  }
  if ([...name].length > MAX_OPTION_NAME_CHARS) {
    return { ok: false, problem: OPTION_NAME_PROBLEMS.tooLong };
  }
  const needle = searchable(name);
  const isTaken = options.some(
    option => option.name !== renaming && searchable(option.name) === needle
  );
  if (isTaken) {
    return { ok: false, problem: OPTION_NAME_PROBLEMS.duplicate };
  }
  if (renaming === undefined && options.length >= MAX_SELECT_OPTIONS) {
    return { ok: false, problem: OPTION_NAME_PROBLEMS.limit };
  }
  return { ok: true, name };
}

/** Result of a bulk entry: the names to add and whether any part was refused. */
export interface BulkOptionNames {
  names: string[];
  hasRefused: boolean;
}

/**
 * Splits a pasted list (`A, B, C`, or one per line) into new option names, in
 * order. Parts that are blank, too long, already options (ignoring case and
 * diacritics), repeated, or past `MAX_SELECT_OPTIONS` are refused.
 */
export function bulkOptionNames(
  options: ReadonlyArray<SelectOptionView>,
  text: string
): BulkOptionNames {
  const names: string[] = [];
  let hasRefused = false;
  const parts = text.split(/[,\n]/).map(part => part.trim());
  for (const part of parts) {
    if (part === '') {
      continue;
    }
    const taken = [
      ...options,
      ...names.map(name => ({ name, color: OPTION_COLORS.default }))
    ];
    const check = checkOptionName(taken, part);
    if (check.ok) {
      names.push(check.name);
    } else {
      hasRefused = true;
    }
  }
  return { names, hasRefused };
}

/** Lower-cased, without diacritics: how the picker compares names. */
function searchable(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** The options whose name contains `query` (all of them for a blank query). */
export function filterSelectOptions(
  options: ReadonlyArray<SelectOptionView>,
  query: string
): SelectOptionView[] {
  const needle = searchable(query.trim());
  if (needle === '') {
    return [...options];
  }
  return options.filter(option => searchable(option.name).includes(needle));
}

/**
 * The name a "Create" row would add for `query`: the trimmed text, or `null`
 * when it is blank or already an option (compared ignoring case).
 */
export function creatableOptionName(
  options: ReadonlyArray<SelectOptionView>,
  query: string
): string | null {
  const name = query.trim();
  if (name === '') {
    return null;
  }
  const needle = searchable(name);
  return options.some(option => searchable(option.name) === needle)
    ? null
    : name;
}
