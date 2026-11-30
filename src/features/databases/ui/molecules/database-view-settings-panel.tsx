import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { sharedMessages } from '@/shared/i18n/messages';
import { ColumnTypeIcon } from '../atoms/column-type-icon';
import type { DropPlacement } from '../../model/column-order';
import { SORT_KEYS } from '../../model/database-view';
import { databaseMessages } from '../../messages';
import { movePanelFocus } from '../panel-keyboard';
import { DatabasePropertyVisibility } from './database-property-visibility';
import type { VisibilityProperty } from './database-property-visibility';
import { DatabaseSortSettings } from './database-sort-settings';
import type { SortValue } from './database-sort-settings';
import './database-panels.css';

const messages = databaseMessages.viewSettings;

const PAGES = {
  root: 'root',
  visibility: 'visibility',
  sort: 'sort',
  properties: 'properties'
} as const;

type Page = (typeof PAGES)[keyof typeof PAGES];

export interface DatabaseViewSettingsPanelProps {
  /** Name of the title column. */
  titleName: string;
  /** Every property, in column order. */
  properties: ReadonlyArray<VisibilityProperty>;
  sort: SortValue | null;
  onClose: () => void;
  onToggleHidden: (columnId: string, isHidden: boolean) => void;
  onSetAllHidden: (isHidden: boolean) => void;
  onMove: (
    movingId: string,
    targetId: string,
    placement: DropPlacement
  ) => void;
  onSortChange: (sort: SortValue | null) => void;
  /** Opens the property menu of a column (the panel closes). */
  onEditProperty: (columnId: string) => void;
}

/**
 * "View settings": entries for property visibility, sort, and the property
 * list, each opening a page with a back arrow. Arrow keys move between rows.
 */
export function DatabaseViewSettingsPanel({
  titleName,
  properties,
  sort,
  onClose,
  onToggleHidden,
  onSetAllHidden,
  onMove,
  onSortChange,
  onEditProperty
}: DatabaseViewSettingsPanelProps) {
  const [page, setPage] = useState<Page>(PAGES.root);
  const panelRef = useRef<HTMLDivElement>(null);
  const isFirstPageRef = useRef(true);

  // Opening a page (or going back) moves focus to its first control.
  useEffect(() => {
    if (isFirstPageRef.current) {
      isFirstPageRef.current = false;
      return;
    }
    panelRef.current
      ?.querySelector<HTMLElement>('[data-panel-item]:not(:disabled)')
      ?.focus();
  }, [page]);

  // The title column is always shown, so it counts too.
  const visibleCount =
    1 + properties.filter(property => !property.isHidden).length;
  const sortName =
    sort === null
      ? null
      : sort.key === SORT_KEYS.title
        ? titleName
        : sort.key === SORT_KEYS.createdAt
          ? messages.sortCreated
          : (properties.find(property => property.id === sort.key)?.name ??
            null);

  function renderHeader(title: string, hasBack: boolean) {
    return (
      <div className="database-panel__header">
        {hasBack ? (
          <IconButton
            icon="arrowLeft"
            size="sm"
            label={messages.back}
            data-panel-item=""
            onClick={() => setPage(PAGES.root)}
          />
        ) : null}
        <span className="database-panel__title">{title}</span>
        <IconButton
          icon="close"
          size="sm"
          className="database-panel__close"
          label={sharedMessages.actions.close}
          data-panel-item=""
          onClick={onClose}
        />
      </div>
    );
  }

  function renderEntry(
    target: Page,
    icon: IconName,
    label: string,
    detail: string | null
  ) {
    return (
      <button
        type="button"
        className="database-panel__row database-panel__entry"
        data-panel-item=""
        onClick={() => setPage(target)}
      >
        <Icon name={icon} size={15} aria-hidden="true" />
        <span className="database-panel__label">{label}</span>
        {detail ? (
          <span className="database-panel__detail">{detail}</span>
        ) : null}
        <Icon
          name="chevronRight"
          size={13}
          className="database-panel__chevron"
          aria-hidden="true"
        />
      </button>
    );
  }

  function renderPage() {
    switch (page) {
      case PAGES.root:
        return (
          <>
            {renderHeader(messages.title, false)}
            {renderEntry(
              PAGES.visibility,
              'eye',
              messages.propertyVisibility,
              String(visibleCount)
            )}
            {renderEntry(
              PAGES.sort,
              'sort',
              messages.sort,
              sortName === null
                ? messages.sortSummaryNone
                : messages.sortSummary(sortName)
            )}
            {renderEntry(
              PAGES.properties,
              'listBullet',
              messages.editProperties,
              null
            )}
          </>
        );
      case PAGES.visibility:
        return (
          <>
            {renderHeader(messages.propertyVisibility, true)}
            <DatabasePropertyVisibility
              titleName={titleName}
              properties={properties}
              onToggleHidden={onToggleHidden}
              onSetAllHidden={onSetAllHidden}
              onMove={onMove}
            />
          </>
        );
      case PAGES.sort:
        return (
          <>
            {renderHeader(messages.sort, true)}
            <DatabaseSortSettings
              titleName={titleName}
              properties={properties}
              sort={sort}
              onChange={onSortChange}
            />
          </>
        );
      case PAGES.properties:
        return (
          <>
            {renderHeader(messages.editProperties, true)}
            {properties.length === 0 ? (
              <p className="database-panel__empty">{messages.noProperties}</p>
            ) : null}
            {properties.map(property => (
              <button
                key={property.id}
                type="button"
                className="database-panel__row database-panel__entry"
                data-panel-item=""
                onClick={() => onEditProperty(property.id)}
              >
                <ColumnTypeIcon type={property.type} size={15} />
                <span className="database-panel__label">{property.name}</span>
                <Icon
                  name="chevronRight"
                  size={13}
                  className="database-panel__chevron"
                  aria-hidden="true"
                />
              </button>
            ))}
          </>
        );
    }
  }

  return (
    <div
      ref={panelRef}
      className="database-panel"
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) =>
        movePanelFocus(event)
      }
    >
      {renderPage()}
    </div>
  );
}
