import { Button } from '@/shared/ui/atoms/button';
import { SORT_DIRECTIONS, SORT_KEYS } from '../../model/database-view';
import type { SortDirection } from '../../model/database-view';
import { databaseMessages } from '../../messages';

const messages = databaseMessages.viewSettings;
const NO_SORT = '';

export interface SortOption {
  id: string;
  name: string;
}

export interface SortValue {
  key: string;
  direction: SortDirection;
}

export interface DatabaseSortSettingsProps {
  /** Name of the title column (sorts by row title). */
  titleName: string;
  properties: ReadonlyArray<SortOption>;
  sort: SortValue | null;
  /** `null` goes back to creation order. */
  onChange: (sort: SortValue | null) => void;
}

/** Sort: a property (or the title, or "Created") and a direction, or none. */
export function DatabaseSortSettings({
  titleName,
  properties,
  sort,
  onChange
}: DatabaseSortSettingsProps) {
  const direction = sort?.direction ?? SORT_DIRECTIONS.ascending;

  return (
    <div className="database-sort">
      <label className="database-sort__field">
        <span className="database-panel__section-title">{messages.sortBy}</span>
        <select
          className="database-panel__field"
          value={sort?.key ?? NO_SORT}
          data-panel-item=""
          onChange={event =>
            onChange(
              event.target.value === NO_SORT
                ? null
                : { key: event.target.value, direction }
            )
          }
        >
          <option value={NO_SORT}>{messages.sortNone}</option>
          <option value={SORT_KEYS.title}>{titleName}</option>
          <option value={SORT_KEYS.createdAt}>{messages.sortCreated}</option>
          {properties.map(property => (
            <option key={property.id} value={property.id}>
              {property.name}
            </option>
          ))}
        </select>
      </label>
      <label className="database-sort__field">
        <span className="database-panel__section-title">
          {messages.sortDirection}
        </span>
        <select
          className="database-panel__field"
          value={direction}
          disabled={sort === null}
          data-panel-item=""
          onChange={event =>
            sort &&
            onChange({
              key: sort.key,
              direction:
                event.target.value === SORT_DIRECTIONS.descending
                  ? SORT_DIRECTIONS.descending
                  : SORT_DIRECTIONS.ascending
            })
          }
        >
          <option value={SORT_DIRECTIONS.ascending}>
            {messages.sortAscending}
          </option>
          <option value={SORT_DIRECTIONS.descending}>
            {messages.sortDescending}
          </option>
        </select>
      </label>
      <Button
        variant="ghost"
        size="sm"
        disabled={sort === null}
        data-panel-item=""
        onClick={() => onChange(null)}
      >
        {messages.clearSort}
      </Button>
    </div>
  );
}
