import type { ColumnType } from './column-value';

/**
 * Types whose label contains `query` (case-insensitive, trimmed), in the given
 * order. An empty query keeps every type.
 */
export function filterColumnTypes(
  types: ReadonlyArray<ColumnType>,
  labelOf: (type: ColumnType) => string,
  query: string
): ColumnType[] {
  const needle = query.trim().toLocaleLowerCase();
  if (needle === '') {
    return [...types];
  }
  return types.filter(type =>
    labelOf(type).toLocaleLowerCase().includes(needle)
  );
}
