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
