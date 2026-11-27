import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import { TextInput } from '@/shared/ui/atoms/text-input';
import './link-url-field.css';

export interface LinkUrlFieldProps {
  /** The URL shown when the field opens (selected, so typing replaces it). */
  initialValue: string;
  /** Accessible name of the field. */
  label: string;
  placeholder: string;
  /**
   * Enter (`shouldReturnFocus`: the caller puts focus back in the text) or
   * leaving the field (focus already went elsewhere).
   */
  onCommit: (url: string, shouldReturnFocus: boolean) => void;
  /** Escape: the link stays as it is. */
  onCancel: () => void;
}

/**
 * The URL of a link being added or edited with `⌘K`: a one-line field that
 * opens focused with its URL selected. Enter sets it, Escape leaves the
 * link unchanged, leaving the field keeps what was typed.
 */
export function LinkUrlField({
  initialValue,
  label,
  placeholder,
  onCommit,
  onCancel
}: LinkUrlFieldProps) {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);
  const isDoneRef = useRef(false);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      isDoneRef.current = true;
      onCommit(value, true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      isDoneRef.current = true;
      onCancel();
    }
  }

  function handleBlur() {
    if (!isDoneRef.current) {
      isDoneRef.current = true;
      onCommit(value, false);
    }
  }

  return (
    <div className="link-url-field">
      <Icon name="link" size={14} className="link-url-field__icon" />
      <TextInput
        ref={inputRef}
        className="link-url-field__input"
        type="url"
        value={value}
        placeholder={placeholder}
        aria-label={label}
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        onChange={event => setValue(event.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
      />
    </div>
  );
}
