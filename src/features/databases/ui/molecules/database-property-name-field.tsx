import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { TextInput } from '@/shared/ui/atoms/text-input';
import { ColumnTypeIcon } from '../atoms/column-type-icon';
import {
  MAX_COLUMN_NAME_CHARS,
  resolveColumnRename
} from '../../model/column-rename';

export interface DatabasePropertyNameFieldProps {
  /** Column type wire string. */
  type: string;
  typeLabel: string;
  currentName: string;
  ariaLabel: string;
  /** Called once with the new, trimmed name when it changed. */
  onRename: (name: string) => void;
  /** Enter: closes the surrounding menu (after a rename, if any). */
  onDone: () => void;
}

/**
 * Top row of the property menu: the type icon and the property name, edited
 * in place. Enter or blur renames; Escape closes the menu without renaming.
 * Arrow keys move on to the menu items (`data-menu-field`).
 */
export function DatabasePropertyNameField({
  type,
  typeLabel,
  currentName,
  ariaLabel,
  onRename,
  onDone
}: DatabasePropertyNameFieldProps) {
  const [draft, setDraft] = useState(currentName);
  const isSettledRef = useRef(false);

  function commit() {
    if (isSettledRef.current) {
      return;
    }
    isSettledRef.current = true;
    const next = resolveColumnRename(draft, currentName);
    if (next !== null) {
      onRename(next);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
      onDone();
    } else if (event.key === 'Escape') {
      // The menu closes on Escape; the blur that follows must not rename.
      isSettledRef.current = true;
    }
  }

  return (
    <div className="database-property-name">
      <span className="database-property-name__type" title={typeLabel}>
        <ColumnTypeIcon type={type} size={15} />
      </span>
      <TextInput
        className="database-property-name__input"
        aria-label={ariaLabel}
        data-menu-field=""
        value={draft}
        maxLength={MAX_COLUMN_NAME_CHARS}
        onChange={event => {
          isSettledRef.current = false;
          setDraft(event.target.value);
        }}
        onKeyDown={handleKeyDown}
        onBlur={commit}
      />
    </div>
  );
}
