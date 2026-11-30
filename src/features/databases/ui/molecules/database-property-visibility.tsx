import { useEffect, useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { ColumnTypeIcon } from '../atoms/column-type-icon';
import type { DropPlacement } from '../../model/column-order';
import { databaseMessages } from '../../messages';

const messages = databaseMessages.viewSettings;

export interface VisibilityProperty {
  id: string;
  name: string;
  /** Column type wire string. */
  type: string;
  isHidden: boolean;
}

export interface DatabasePropertyVisibilityProps {
  /** Name of the title column: always shown, listed first. */
  titleName: string;
  /** Every property, in column order. */
  properties: ReadonlyArray<VisibilityProperty>;
  onToggleHidden: (columnId: string, isHidden: boolean) => void;
  onSetAllHidden: (isHidden: boolean) => void;
  /** Moves a property right before or after another one. */
  onMove: (
    movingId: string,
    targetId: string,
    placement: DropPlacement
  ) => void;
}

interface DropTarget {
  id: string;
  placement: DropPlacement;
}

/**
 * Property visibility list: a search, "Shown in table" (with the title first,
 * always shown) and "Hidden in table", each with a bulk toggle. Rows are
 * reordered by dragging their handle, or with Alt+ArrowUp / Alt+ArrowDown on it.
 */
export function DatabasePropertyVisibility({
  titleName,
  properties,
  onToggleHidden,
  onSetAllHidden,
  onMove
}: DatabasePropertyVisibilityProps) {
  const [query, setQuery] = useState('');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [focusHandleId, setFocusHandleId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Keep keyboard focus on a moved property once the new order arrives.
  useEffect(() => {
    if (focusHandleId === null) {
      return;
    }
    const handle = listRef.current?.querySelector<HTMLElement>(
      `[data-handle-id="${focusHandleId}"]`
    );
    if (handle && handle !== document.activeElement) {
      handle.focus();
    }
  }, [properties, focusHandleId]);

  const needle = query.trim().toLocaleLowerCase();
  const matches = (name: string) =>
    needle === '' || name.toLocaleLowerCase().includes(needle);
  const shown = properties.filter(
    property => !property.isHidden && matches(property.name)
  );
  const hidden = properties.filter(
    property => property.isHidden && matches(property.name)
  );
  const hasShown = properties.some(property => !property.isHidden);
  const hasHidden = properties.some(property => property.isHidden);

  function handleHandleKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    list: ReadonlyArray<VisibilityProperty>,
    index: number
  ) {
    if (!event.altKey) {
      return;
    }
    const step =
      event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    const neighbour = list[index + step];
    const moving = list[index];
    if (step === 0 || !neighbour || !moving) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    setFocusHandleId(moving.id);
    onMove(moving.id, neighbour.id, step < 0 ? 'before' : 'after');
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>, targetId: string) {
    if (draggingId === null || draggingId === targetId) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const box = event.currentTarget.getBoundingClientRect();
    const placement: DropPlacement =
      event.clientY < box.top + box.height / 2 ? 'before' : 'after';
    if (dropTarget?.id !== targetId || dropTarget.placement !== placement) {
      setDropTarget({ id: targetId, placement });
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (draggingId !== null && dropTarget !== null) {
      onMove(draggingId, dropTarget.id, dropTarget.placement);
    }
    setDraggingId(null);
    setDropTarget(null);
  }

  function renderRow(
    property: VisibilityProperty,
    list: ReadonlyArray<VisibilityProperty>,
    index: number
  ) {
    const dropClass =
      dropTarget?.id === property.id
        ? ` database-visibility__row--drop-${dropTarget.placement}`
        : '';
    return (
      <div
        key={property.id}
        className={`database-panel__row database-visibility__row${dropClass}`}
        onDragOver={event => handleDragOver(event, property.id)}
        onDragLeave={() => setDropTarget(null)}
        onDrop={handleDrop}
      >
        <button
          type="button"
          className="database-visibility__handle"
          aria-label={messages.reorderProperty(property.name)}
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
          data-panel-item=""
          data-handle-id={property.id}
          draggable
          onDragStart={event => {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', property.name);
            setDraggingId(property.id);
          }}
          onDragEnd={() => {
            setDraggingId(null);
            setDropTarget(null);
          }}
          onKeyDown={event => handleHandleKeyDown(event, list, index)}
          onBlur={() => setFocusHandleId(null)}
        >
          <Icon name="grip" size={14} aria-hidden="true" />
        </button>
        <ColumnTypeIcon type={property.type} size={15} />
        <span className="database-panel__label">{property.name}</span>
        <IconButton
          icon={property.isHidden ? 'eyeOff' : 'eye'}
          size="sm"
          className="database-visibility__toggle"
          label={
            property.isHidden
              ? messages.showProperty(property.name)
              : messages.hideProperty(property.name)
          }
          aria-pressed={!property.isHidden}
          data-panel-item=""
          onClick={() => onToggleHidden(property.id, !property.isHidden)}
        />
      </div>
    );
  }

  return (
    <div className="database-visibility" ref={listRef}>
      <input
        className="database-panel__field"
        aria-label={messages.searchLabel}
        placeholder={messages.searchPlaceholder}
        value={query}
        data-panel-item=""
        onChange={event => setQuery(event.target.value)}
      />
      <div className="database-panel__section">
        <span className="database-panel__section-title">
          {messages.shownInTable}
        </span>
        {hasShown ? (
          <button
            type="button"
            className="database-panel__link"
            data-panel-item=""
            onClick={() => onSetAllHidden(true)}
          >
            {messages.hideAll}
          </button>
        ) : null}
      </div>
      {matches(titleName) ? (
        <div className="database-panel__row database-visibility__row">
          <span className="database-visibility__handle database-visibility__handle--static">
            <Icon name="grip" size={14} aria-hidden="true" />
          </span>
          <ColumnTypeIcon type="title" size={15} />
          <span className="database-panel__label">{titleName}</span>
          <IconButton
            icon="eye"
            size="sm"
            className="database-visibility__toggle"
            label={messages.titleAlwaysShown(titleName)}
            disabled
          />
        </div>
      ) : null}
      {shown.map((property, index) => renderRow(property, shown, index))}
      {hasHidden ? (
        <>
          <div className="database-panel__section">
            <span className="database-panel__section-title">
              {messages.hiddenInTable}
            </span>
            <button
              type="button"
              className="database-panel__link"
              data-panel-item=""
              onClick={() => onSetAllHidden(false)}
            >
              {messages.showAll}
            </button>
          </div>
          {hidden.map((property, index) => renderRow(property, hidden, index))}
        </>
      ) : null}
    </div>
  );
}
