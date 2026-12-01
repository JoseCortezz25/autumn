import { DatabaseCheckbox } from '../atoms/database-checkbox';
import { DatabaseTextField } from '../atoms/database-text-field';
import { DatabaseDateCell } from './database-date-cell';
import type { DatabaseTextFieldType } from '../atoms/database-text-field';
import type { ColumnDto } from '../../api/database.contracts';
import {
  COLUMN_TYPES,
  MAX_TEXT_VALUE_CHARS,
  cellText,
  isChecked,
  isEditableColumnType,
  isUrlValue,
  parseCellInput
} from '../../model/column-value';
import type { ColumnType } from '../../model/column-value';
import type { CellValue } from '../../hooks/use-database-actions';
import { nextOptionColor, selectOptionsOf } from '../../model/select-options';
import { databaseMessages } from '../../messages';
import { DatabaseSelectCell } from './database-select-cell';
import type { DatabaseSelectOptionHandlers } from './database-select-cell';
import { Icon } from '@/shared/ui/atoms/icon';
import { IconButton } from '@/shared/ui/atoms/icon-button';

export interface DatabaseCellProps {
  column: ColumnDto;
  value: unknown;
  isInvalid: boolean;
  /** Accessible name prefix, e.g. the column name. */
  ariaLabel: string;
  /**
   * Text of a read-only cell: the formatted time of a computed column. Cells
   * of a type this build does not know show their raw value read-only.
   */
  readOnlyText?: string;
  onCommit: (value: CellValue) => void;
  onInvalidInput: () => void;
  /** Opens a URL cell's link outside the app. */
  onOpenLink: (href: string) => void;
  /** Option management of a select cell's picker. */
  selectHandlers: DatabaseSelectOptionHandlers;
}

const INPUT_TYPES: Partial<Record<ColumnType, DatabaseTextFieldType>> = {
  [COLUMN_TYPES.number]: 'number',
  [COLUMN_TYPES.url]: 'url',
  [COLUMN_TYPES.email]: 'email',
  [COLUMN_TYPES.phone]: 'tel'
};

/** One cell; the editor is chosen by the column type. */
export function DatabaseCell({
  column,
  value,
  isInvalid,
  ariaLabel,
  readOnlyText,
  onCommit,
  onInvalidInput,
  onOpenLink,
  selectHandlers
}: DatabaseCellProps) {
  const options = column.options ?? [];
  const shownValue = isInvalid ? null : value;

  if (!isEditableColumnType(column.type)) {
    const text = readOnlyText ?? cellText(value);
    return (
      <div className="database-cell database-cell--read-only">
        <span
          className="database-cell__text"
          aria-label={databaseMessages.readOnlyCell(ariaLabel)}
        >
          {text}
        </span>
      </div>
    );
  }
  const type = column.type;

  function renderEditor() {
    switch (type) {
      case COLUMN_TYPES.checkbox:
        return (
          <DatabaseCheckbox
            checked={!isInvalid && isChecked(value)}
            ariaLabel={ariaLabel}
            onChange={onCommit}
          />
        );
      case COLUMN_TYPES.date:
        return (
          <DatabaseDateCell
            value={typeof shownValue === 'string' ? shownValue : null}
            ariaLabel={ariaLabel}
            onCommit={onCommit}
          />
        );
      case COLUMN_TYPES.select:
        return (
          <DatabaseSelectCell
            value={typeof shownValue === 'string' ? shownValue : null}
            options={selectOptionsOf(column)}
            newOptionColor={nextOptionColor(options.length)}
            ariaLabel={ariaLabel}
            onChange={onCommit}
            handlers={selectHandlers}
          />
        );
      default:
        return (
          <DatabaseTextField
            type={INPUT_TYPES[type] ?? 'text'}
            value={isInvalid ? '' : cellText(shownValue)}
            ariaLabel={ariaLabel}
            maxLength={
              type === COLUMN_TYPES.number ? undefined : MAX_TEXT_VALUE_CHARS
            }
            onCommit={text => {
              const parsed = parseCellInput(type, text, options);
              if (parsed.kind === 'invalid') {
                onInvalidInput();
              } else {
                onCommit(parsed.value);
              }
            }}
          />
        );
    }
  }

  const link =
    type === COLUMN_TYPES.url &&
    typeof shownValue === 'string' &&
    isUrlValue(shownValue)
      ? shownValue
      : null;

  return (
    <div className="database-cell">
      {renderEditor()}
      {link ? (
        <IconButton
          icon="externalLink"
          size="sm"
          label={databaseMessages.openLink}
          className="database-cell__action"
          onClick={() => onOpenLink(link)}
        />
      ) : null}
      {isInvalid ? (
        <span
          className="database-cell__invalid"
          role="img"
          aria-label={databaseMessages.invalidCell}
          title={databaseMessages.invalidCell}
        >
          <Icon name="alert" size={12} />
        </span>
      ) : null}
    </div>
  );
}
