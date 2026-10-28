import { useState } from 'react';
import { Dialog } from '@/shared/ui/molecules/dialog';
import { Button } from '@/shared/ui/atoms/button';
import { TextInput } from '@/shared/ui/atoms/text-input';
import { sharedMessages } from '@/shared/i18n/messages';
import { MAX_GROUP_NAME_CHARS } from '../../api/group.contracts';
import { groupMessages } from '../../messages';
import './group-name-dialog.css';

export interface GroupNameDialogProps {
  mode: 'create' | 'rename';
  initialName: string;
  errorMessage: string | null;
  isSubmitting: boolean;
  onSubmit: (name: string) => void;
  onClose: () => void;
}

/** Create/rename group form. Mount it only while open (`key` resets the field). */
export function GroupNameDialog({
  mode,
  initialName,
  errorMessage,
  isSubmitting,
  onSubmit,
  onClose
}: GroupNameDialogProps) {
  const [name, setName] = useState(initialName);
  const copy =
    mode === 'create' ? groupMessages.createDialog : groupMessages.renameDialog;
  const canSubmit = name.trim().length > 0 && !isSubmitting;

  return (
    <Dialog
      isOpen
      title={copy.title}
      onClose={onClose}
      onSubmit={() => {
        if (canSubmit) {
          onSubmit(name);
        }
      }}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            {sharedMessages.actions.cancel}
          </Button>
          <Button type="submit" variant="primary" disabled={!canSubmit}>
            {copy.confirm}
          </Button>
        </>
      }
    >
      <label className="group-dialog__label">
        <span>{groupMessages.nameLabel}</span>
        <TextInput
          autoFocus
          value={name}
          maxLength={MAX_GROUP_NAME_CHARS}
          placeholder={groupMessages.namePlaceholder}
          aria-invalid={errorMessage ? true : undefined}
          onChange={event => setName(event.target.value)}
        />
      </label>
      {errorMessage ? (
        <p className="group-dialog__error" role="alert">
          {errorMessage}
        </p>
      ) : null}
    </Dialog>
  );
}
