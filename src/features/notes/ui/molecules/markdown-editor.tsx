import type { ClipboardEvent, Ref } from 'react';
import './markdown-editor.css';

export interface TextSelection {
  start: number;
  end: number;
}

export interface MarkdownEditorProps {
  value: string;
  ariaLabel: string;
  placeholder: string;
  textareaRef?: Ref<HTMLTextAreaElement>;
  onChange: (value: string) => void;
  onBlur: () => void;
  /** Image files pasted from the clipboard, with the selection they replace. */
  onImageFiles: (files: File[], selection: TextSelection) => void;
}

function imageFiles(list: FileList | null): File[] {
  return list
    ? Array.from(list).filter(file => file.type.startsWith('image/'))
    : [];
}

/**
 * Plain-text Markdown editor that grows with its content (so the title and
 * body scroll as one document) and reports pasted images upward. Dropped
 * files are handled by the surrounding drop zone.
 */
export function MarkdownEditor({
  value,
  ariaLabel,
  placeholder,
  textareaRef,
  onChange,
  onBlur,
  onImageFiles
}: MarkdownEditorProps) {
  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const files = imageFiles(event.clipboardData.files);
    if (files.length === 0) {
      return;
    }
    event.preventDefault();
    const { selectionStart, selectionEnd } = event.currentTarget;
    onImageFiles(files, { start: selectionStart, end: selectionEnd });
  }

  return (
    // The hidden mirror (`data-value` → `::after`) sizes the grid cell, so the
    // textarea auto-grows without measuring or scroll jumps.
    <div className="markdown-editor" data-value={`${value} `}>
      <textarea
        ref={textareaRef}
        className="markdown-editor__input"
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={value}
        spellCheck
        onChange={event => onChange(event.target.value)}
        onBlur={onBlur}
        onPaste={handlePaste}
      />
    </div>
  );
}
