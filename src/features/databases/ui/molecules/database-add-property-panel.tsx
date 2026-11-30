import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import { TextInput } from '@/shared/ui/atoms/text-input';
import { ColumnTypeIcon } from '../atoms/column-type-icon';
import { MAX_COLUMN_NAME_CHARS } from '../../model/column-rename';
import { filterColumnTypes } from '../../model/column-type-search';
import type { ColumnType } from '../../model/column-value';
import { movePanelFocus } from '../panel-keyboard';
import './database-panels.css';

export interface DatabaseAddPropertyPanelLabels {
  nameLabel: string;
  namePlaceholder: string;
  searchLabel: string;
  searchPlaceholder: string;
  noTypes: string;
}

export interface DatabaseAddPropertyPanelProps {
  types: ReadonlyArray<ColumnType>;
  typeLabel: (type: ColumnType) => string;
  labels: DatabaseAddPropertyPanelLabels;
  /** The typed name (possibly empty) and the picked type. */
  onPick: (name: string, type: ColumnType) => void;
}

const GRID_COLUMNS = 2;

/**
 * "Add property": a name field, a type search and a two-column grid of the
 * types. Enter in a field picks the first matching type. Arrow keys move
 * between the fields and across the grid.
 */
export function DatabaseAddPropertyPanel({
  types,
  typeLabel,
  labels,
  onPick
}: DatabaseAddPropertyPanelProps) {
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const gridRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const matches = filterColumnTypes(types, typeLabel, query);

  function handleFieldKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault();
      const first = matches[0];
      if (first !== undefined) {
        onPick(name, first);
      }
    }
  }

  function handleGridKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const steps: Record<string, number> = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowDown: GRID_COLUMNS,
      ArrowUp: -GRID_COLUMNS
    };
    const step = steps[event.key];
    const buttons = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('button')
    );
    const index = buttons.findIndex(
      button => button === document.activeElement
    );
    if (step === undefined || index === -1) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const target = index + step;
    if (target < 0) {
      searchRef.current?.focus();
    } else if (target < buttons.length) {
      buttons[target]?.focus();
    }
  }

  function handlePanelKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowDown' && event.target === searchRef.current) {
      event.preventDefault();
      gridRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
      return;
    }
    movePanelFocus(event);
  }

  return (
    <div
      className="database-panel database-add-property"
      onKeyDown={handlePanelKeyDown}
    >
      <TextInput
        className="database-add-property__name"
        aria-label={labels.nameLabel}
        placeholder={labels.namePlaceholder}
        value={name}
        maxLength={MAX_COLUMN_NAME_CHARS}
        data-panel-item=""
        onChange={event => setName(event.target.value)}
        onKeyDown={handleFieldKeyDown}
      />
      <div className="database-panel__search">
        <Icon name="search" size={13} aria-hidden="true" />
        <input
          ref={searchRef}
          className="database-panel__search-input"
          aria-label={labels.searchLabel}
          placeholder={labels.searchPlaceholder}
          value={query}
          data-panel-item=""
          onChange={event => setQuery(event.target.value)}
          onKeyDown={handleFieldKeyDown}
        />
      </div>
      {matches.length > 0 ? (
        <div
          ref={gridRef}
          className="database-add-property__grid"
          onKeyDown={handleGridKeyDown}
        >
          {matches.map(type => (
            <button
              key={type}
              type="button"
              className="database-panel__row database-add-property__type"
              onClick={() => onPick(name, type)}
            >
              <ColumnTypeIcon type={type} size={15} />
              <span className="database-panel__label">{typeLabel(type)}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="database-panel__empty">{labels.noTypes}</p>
      )}
    </div>
  );
}
