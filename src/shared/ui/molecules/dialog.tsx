import { useEffect, useId, useRef } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { sharedMessages } from '@/shared/i18n/messages';
import './dialog.css';

export interface DialogProps {
  isOpen: boolean;
  title: string;
  description?: string;
  children?: ReactNode;
  /** Footer buttons; a `type="submit"` button triggers `onSubmit`. */
  actions: ReactNode;
  /** `wide` for dialogs with navigation (e.g. settings sections). */
  size?: 'default' | 'wide';
  onClose: () => void;
  onSubmit?: () => void;
}

/** Modal built on the native `<dialog>` (focus trap, Escape, top layer). */
export function Dialog({
  isOpen,
  title,
  description,
  children,
  actions,
  size = 'default',
  onClose,
  onSubmit
}: DialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit?.();
  }

  return (
    <dialog
      ref={dialogRef}
      className={size === 'wide' ? 'ui-dialog ui-dialog--wide' : 'ui-dialog'}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
      onClick={event => {
        if (event.target === dialogRef.current) {
          onClose();
        }
      }}
    >
      {isOpen ? (
        <form className="ui-dialog__panel" onSubmit={handleSubmit}>
          <header className="ui-dialog__header">
            <h2 id={titleId} className="ui-dialog__title">
              {title}
            </h2>
            <IconButton
              icon="close"
              size="sm"
              label={sharedMessages.actions.close}
              onClick={onClose}
            />
          </header>
          {description ? (
            <p id={descriptionId} className="ui-dialog__description">
              {description}
            </p>
          ) : null}
          {children ? <div className="ui-dialog__body">{children}</div> : null}
          <footer className="ui-dialog__footer">{actions}</footer>
        </form>
      ) : null}
    </dialog>
  );
}
