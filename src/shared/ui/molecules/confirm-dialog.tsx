import { Button } from '@/shared/ui/atoms/button';
import { Dialog } from './dialog';
import { sharedMessages } from '@/shared/i18n/messages';

export interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  isDanger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  isOpen,
  title,
  description,
  confirmLabel,
  isDanger = false,
  onConfirm,
  onCancel
}: ConfirmDialogProps) {
  return (
    <Dialog
      isOpen={isOpen}
      title={title}
      description={description}
      onClose={onCancel}
      onSubmit={onConfirm}
      actions={
        <>
          <Button variant="secondary" onClick={onCancel}>
            {sharedMessages.actions.cancel}
          </Button>
          <Button
            type="submit"
            variant={isDanger ? 'danger' : 'primary'}
            autoFocus
          >
            {confirmLabel}
          </Button>
        </>
      }
    />
  );
}
