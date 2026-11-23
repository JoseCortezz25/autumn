import type { KeyboardEvent, MouseEvent, Ref } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { TextInput } from '@/shared/ui/atoms/text-input';
import './find-bar.css';

export interface FindBarLabels {
  /** Accessible name of the bar and its field. */
  label: string;
  placeholder: string;
  /** "3 of 12" (1-based position). */
  matchPosition: (current: number, total: number) => string;
  noResults: string;
  previous: string;
  next: string;
  close: string;
}

export interface FindBarProps {
  query: string;
  matchCount: number;
  /** 0-based active match; `null` when there are none. */
  activeIndex: number | null;
  labels: FindBarLabels;
  inputRef?: Ref<HTMLInputElement>;
  onQueryChange: (query: string) => void;
  onNext: () => void;
  onPrevious: () => void;
  /** Escape or the close button. */
  onClose: () => void;
}

function countLabel(
  query: string,
  matchCount: number,
  activeIndex: number | null,
  labels: FindBarLabels
): string {
  if (query === '') {
    return '';
  }
  if (matchCount === 0 || activeIndex === null) {
    return labels.noResults;
  }
  return labels.matchPosition(activeIndex + 1, matchCount);
}

/** A click on previous/next leaves keyboard focus in the field. */
function keepFieldFocus(event: MouseEvent<HTMLButtonElement>) {
  event.preventDefault();
}

/**
 * The find-in-note bar: field, match counter, previous/next and close. Enter
 * goes to the next match, Shift+Enter to the previous one, Escape closes.
 */
export function FindBar({
  query,
  matchCount,
  activeIndex,
  labels,
  inputRef,
  onQueryChange,
  onNext,
  onPrevious,
  onClose
}: FindBarProps) {
  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (event.shiftKey) {
        onPrevious();
      } else {
        onNext();
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  }

  const hasMatches = matchCount > 0;
  return (
    <div className="find-bar" role="search" aria-label={labels.label}>
      <Icon name="search" size={14} className="find-bar__icon" />
      <TextInput
        ref={inputRef}
        className="find-bar__field"
        type="text"
        value={query}
        placeholder={labels.placeholder}
        aria-label={labels.label}
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        onChange={event => onQueryChange(event.target.value)}
        onKeyDown={handleKeyDown}
      />
      <span className="find-bar__count" role="status">
        {countLabel(query, matchCount, activeIndex, labels)}
      </span>
      <IconButton
        icon="chevronUp"
        size="sm"
        label={labels.previous}
        aria-keyshortcuts="Shift+Enter"
        disabled={!hasMatches}
        onMouseDown={keepFieldFocus}
        onClick={onPrevious}
      />
      <IconButton
        icon="chevronDown"
        size="sm"
        label={labels.next}
        aria-keyshortcuts="Enter"
        disabled={!hasMatches}
        onMouseDown={keepFieldFocus}
        onClick={onNext}
      />
      <IconButton
        icon="close"
        size="sm"
        label={labels.close}
        aria-keyshortcuts="Escape"
        onClick={onClose}
      />
    </div>
  );
}
