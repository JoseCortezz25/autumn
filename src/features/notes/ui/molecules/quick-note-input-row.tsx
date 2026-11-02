import type { KeyboardEvent, RefObject } from 'react';
import { QuickNoteSendButton } from '../atoms/quick-note-send-button';
import { QuickNoteTextArea } from '../atoms/quick-note-text-area';
import './quick-note-input-row.css';

export interface QuickNoteInputRowProps {
  value: string;
  placeholder: string;
  inputLabel: string;
  sendLabel: string;
  describedBy?: string;
  isSending: boolean;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onValueChange: (value: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  onSend: () => void;
}

/** Pill-shaped row: the text field on the left, the send button on the right. */
export function QuickNoteInputRow({
  value,
  placeholder,
  inputLabel,
  sendLabel,
  describedBy,
  isSending,
  inputRef,
  onValueChange,
  onKeyDown,
  onSend
}: QuickNoteInputRowProps) {
  return (
    <div className="quick-note-input-row">
      <QuickNoteTextArea
        value={value}
        placeholder={placeholder}
        label={inputLabel}
        describedBy={describedBy}
        inputRef={inputRef}
        onValueChange={onValueChange}
        onKeyDown={onKeyDown}
      />
      <QuickNoteSendButton
        label={sendLabel}
        disabled={isSending || value.trim() === ''}
        onPress={onSend}
      />
    </div>
  );
}
