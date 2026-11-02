import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { toAppError } from '@/shared/ipc/app-error';
import { getSharedErrorMessage } from '@/shared/i18n/messages';
import { createNoteFromText, hideQuickNote } from '../../api/note-client';
import { noteMessages } from '../../messages';
import { QuickNoteInputRow } from '../molecules/quick-note-input-row';
import './quick-note-overlay.css';

const HINT_ID = 'quick-note-hint';

type SaveStatus =
  { kind: 'idle' } | { kind: 'saving' } | { kind: 'failed'; message: string };

/**
 * Keyboard contract: Enter creates the note and hides the overlay; Shift+Enter
 * inserts a newline; Escape hides the overlay without saving. Blank text does
 * nothing. The field takes focus on open, and the window is reused between
 * shortcut presses, so the input is cleared when it is dismissed.
 */
export function QuickNoteOverlay() {
  const [text, setText] = useState('');
  const [status, setStatus] = useState<SaveStatus>({ kind: 'idle' });
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const isSavingRef = useRef(false);
  const isSending = status.kind === 'saving';

  useEffect(() => {
    const focusInput = () => inputRef.current?.focus();
    focusInput();
    // Each shortcut press shows the same window again; focus it every time.
    window.addEventListener('focus', focusInput);
    return () => window.removeEventListener('focus', focusInput);
  }, []);

  function handleDismiss() {
    setText('');
    setStatus({ kind: 'idle' });
    // Hiding is best effort: the window is only reused, never destroyed.
    void hideQuickNote().catch(() => undefined);
  }

  function handleValueChange(value: string) {
    setText(value);
    if (status.kind === 'failed') {
      setStatus({ kind: 'idle' });
    }
  }

  async function handleSend() {
    if (isSavingRef.current) {
      return;
    }
    isSavingRef.current = true;
    setStatus({ kind: 'saving' });
    try {
      const note = await createNoteFromText(text);
      if (note === null) {
        setStatus({ kind: 'idle' });
        return;
      }
      handleDismiss();
    } catch (error: unknown) {
      const appError = toAppError(error);
      setStatus({
        kind: 'failed',
        message: getSharedErrorMessage(appError.code)
      });
    } finally {
      isSavingRef.current = false;
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Keys pressed while an IME composes characters belong to the IME.
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      handleDismiss();
      return;
    }
    // Shift+Enter keeps the browser default (a newline).
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void handleSend();
    }
  }

  return (
    <div className="quick-note-overlay">
      <QuickNoteInputRow
        value={text}
        placeholder={noteMessages.quickNote.placeholder}
        inputLabel={noteMessages.quickNote.inputLabel}
        sendLabel={noteMessages.quickNote.sendLabel}
        describedBy={HINT_ID}
        isSending={isSending}
        inputRef={inputRef}
        onValueChange={handleValueChange}
        onKeyDown={handleKeyDown}
        onSend={() => void handleSend()}
      />
      <p id={HINT_ID} className="quick-note-hint">
        {noteMessages.quickNote.hint}
      </p>
      {status.kind === 'failed' ? (
        <p role="alert" className="quick-note-error">
          {status.message}
        </p>
      ) : null}
    </div>
  );
}
