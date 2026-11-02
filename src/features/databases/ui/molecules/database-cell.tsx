import { DatabaseCheckbox } from '../atoms/database-checkbox';
import { DatabaseSelect } from '../atoms/database-select';
import { DatabaseTextField } from '../atoms/database-text-field';
import type { ColumnDto } from '../../api/database.contracts';
import {
  COLUMN_TYPES,
  cellText,
  isChecked,
  isColumnType,
  parseCellInput
} from '../../model/column-value';
import type { CellValue } from '../../hooks/use-database-actions';
import { databaseMessages } from '../../messages';
import { Icon } from '@/shared/ui/atoms/icon';

export interface DatabaseCellProps {
  column: ColumnDto;
  value: unknown;
  isInvalid: boolean;
  /** Accessible name prefix, e.g. the column name. */
  ariaLabel: string;
  onCommit: (value: CellValue) => void;
  onInvalidInput: () => void;
}

/** One editable cell; the input is chosen by the column type. */
export function DatabaseCell({
  column,
  value,
  isInvalid,
  ariaLabel,
  onCommit,
  onInvalidInput
}: DatabaseCellProps) {
  const options = column.options ?? [];
  const type = isColumnType(column.type) ? column.type : COLUMN_TYPES.text;
  const shownValue = isInvalid ? null : value;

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
      case COLUMN_TYPES.select:
        return (
          <DatabaseSelect
            value={typeof shownValue === 'string' ? shownValue : null}
            options={options}
            ariaLabel={ariaLabel}
            emptyLabel={databaseMessages.selectEmpty}
            onChange={onCommit}
          />
        );
      case COLUMN_TYPES.number:
      case COLUMN_TYPES.date:
      case COLUMN_TYPES.text:
        return (
          <DatabaseTextField
            type={type === COLUMN_TYPES.text ? 'text' : type}
            value={isInvalid ? '' : cellText(shownValue)}
            ariaLabel={ariaLabel}
            maxLength={type === COLUMN_TYPES.text ? 1000 : undefined}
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

  return (
    <div className="database-cell">
      {renderEditor()}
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
