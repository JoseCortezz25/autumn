import { useState } from 'react';
import { Dialog } from '@/shared/ui/molecules/dialog';
import { Button } from '@/shared/ui/atoms/button';
import { TextInput } from '@/shared/ui/atoms/text-input';
import { sharedMessages } from '@/shared/i18n/messages';
import { MAX_MEETING_TITLE_CHARS } from '../../api/meeting.contracts';
import { meetingMessages } from '../../messages';
import './create-meeting-dialog.css';

export interface CreateMeetingDialogProps {
  errorMessage: string | null;
  isSubmitting: boolean;
  onSubmit: (title: string) => void;
  onClose: () => void;
}

/** Title form for a new meeting. Mount it only while open. */
export function CreateMeetingDialog({
  errorMessage,
  isSubmitting,
  onSubmit,
  onClose
}: CreateMeetingDialogProps) {
  const [title, setTitle] = useState('');
  const canSubmit = title.trim().length > 0 && !isSubmitting;

  return (
    <Dialog
      isOpen
      title={meetingMessages.createDialog.title}
      onClose={onClose}
      onSubmit={() => {
        if (canSubmit) {
          onSubmit(title.trim());
        }
      }}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            {sharedMessages.actions.cancel}
          </Button>
          <Button type="submit" variant="primary" disabled={!canSubmit}>
            {meetingMessages.createDialog.confirm}
          </Button>
        </>
      }
    >
      <label className="create-meeting-dialog__label">
        <span>{meetingMessages.createDialog.nameLabel}</span>
        <TextInput
          autoFocus
          value={title}
          maxLength={MAX_MEETING_TITLE_CHARS}
          placeholder={meetingMessages.createDialog.placeholder}
          aria-invalid={errorMessage ? true : undefined}
          onChange={event => setTitle(event.target.value)}
        />
      </label>
      {errorMessage ? (
        <p className="create-meeting-dialog__error" role="alert">
          {errorMessage}
        </p>
      ) : null}
    </Dialog>
  );
}
