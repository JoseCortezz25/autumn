import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Button } from '@/shared/ui/atoms/button';
import { TextInput } from '@/shared/ui/atoms/text-input';
import { sharedMessages } from '@/shared/i18n/messages';
import { resolveColumnRename } from '../../model/column-rename';
import { databaseMessages } from '../../messages';
import './database-rename-item.css';

export interface DatabaseRenameItemProps {
  currentName: string;
  maxLength?: number;
  /** Called once with the new name when it is committed (Enter or Save). */
  onCommit: (name: string) => void;
  /** Closes the surrounding menu after a commit. */
  onDone: () => void;
}

/** Menu row that reveals a name input in place; Escape cancels back to the row. */
export function DatabaseRenameItem({
  currentName,
  maxLength = 80,
  onCommit,
  onDone
}: DatabaseRenameItemProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(currentName);
  const rowRef = useRef<HTMLButtonElement>(null);
  const wasEditingRef = useRef(false);

  useEffect(() => {
    if (!isEditing && wasEditingRef.current) {
      rowRef.current?.focus();
    }
    wasEditingRef.current = isEditing;
  }, [isEditing]);

  function commit() {
    const next = resolveColumnRename(draft, currentName);
    if (next !== null) {
      onCommit(next);
    }
    onDone();
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Keep arrow/Home/End/Tab inside the text field instead of the menu's roving focus.
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setIsEditing(false);
    }
  }

  if (!isEditing) {
    return (
      <button
        ref={rowRef}
        type="button"
        role="menuitem"
        className="ui-menu__item"
        onClick={() => {
          setDraft(currentName);
          setIsEditing(true);
        }}
      >
        <span className="ui-menu__check" />
        <span className="ui-menu__label">
          {databaseMessages.columnActions.rename}
        </span>
      </button>
    );
  }

  return (
    <div className="database-rename-item">
      <TextInput
        aria-label={databaseMessages.renameColumn}
        value={draft}
        maxLength={maxLength}
        autoFocus
        onChange={event => setDraft(event.target.value)}
        onKeyDown={handleInputKeyDown}
      />
      <Button type="button" variant="primary" size="sm" onClick={commit}>
        {sharedMessages.actions.save}
      </Button>
    </div>
  );
}
