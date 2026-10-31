import { useLayoutEffect, useRef } from 'react';
import type { Ref, TextareaHTMLAttributes } from 'react';
import './note-title-input.css';

export interface NoteTitleInputProps extends Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  'className' | 'rows'
> {
  ref?: Ref<HTMLTextAreaElement>;
}

const supportsFieldSizing =
  typeof CSS !== 'undefined' &&
  typeof CSS.supports === 'function' &&
  CSS.supports('field-sizing', 'content');

/**
 * The note title: a one-line field that wraps onto as many lines as it needs
 * (long titles never clip at narrow widths). It stays a single logical line:
 * the owner commits on Enter and strips pasted line breaks. Browsers without
 * `field-sizing: content` grow it to its content height here.
 */
export function NoteTitleInput({ ref, value, ...rest }: NoteTitleInputProps) {
  const localRef = useRef<HTMLTextAreaElement | null>(null);

  useLayoutEffect(() => {
    const element = localRef.current;
    if (supportsFieldSizing || !element) {
      return;
    }
    function fit() {
      if (!element) {
        return;
      }
      element.style.height = 'auto';
      element.style.height = `${element.scrollHeight}px`;
    }
    fit();
    // The wrap changes with the pane width (window resize, split, panel).
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [value]);

  function setRefs(element: HTMLTextAreaElement | null) {
    localRef.current = element;
    if (typeof ref === 'function') {
      ref(element);
    } else if (ref) {
      ref.current = element;
    }
  }

  return (
    <textarea
      ref={setRefs}
      className="note-title-input"
      rows={1}
      value={value}
      {...rest}
    />
  );
}
