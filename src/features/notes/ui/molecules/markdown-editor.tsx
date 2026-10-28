import type { ClipboardEvent, DragEvent, Ref } from 'react';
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
  /** Image files pasted or dropped, with the selection they should replace. */
  onImageFiles: (files: File[], selection: TextSelection) => void;
}

function imageFiles(list: FileList | null): File[] {
  return list
    ? Array.from(list).filter(file => file.type.startsWith('image/'))
    : [];
}

/** Plain-text Markdown editor that reports pasted/dropped images upward. */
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

  function handleDragOver(event: DragEvent<HTMLTextAreaElement>) {
    if (event.dataTransfer.types.includes('Files')) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    }
  }

  function handleDrop(event: DragEvent<HTMLTextAreaElement>) {
    const files = imageFiles(event.dataTransfer.files);
    if (files.length === 0) {
      return;
    }
    event.preventDefault();
    const { selectionStart, selectionEnd } = event.currentTarget;
    onImageFiles(files, { start: selectionStart, end: selectionEnd });
  }

  return (
    <textarea
      ref={textareaRef}
      className="markdown-editor"
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={value}
      spellCheck
      onChange={event => onChange(event.target.value)}
      onBlur={onBlur}
      onPaste={handlePaste}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    />
  );
}
