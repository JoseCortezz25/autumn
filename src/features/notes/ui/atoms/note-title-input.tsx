import type { InputHTMLAttributes, Ref } from 'react';
import './note-title-input.css';

export interface NoteTitleInputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'className'
> {
  ref?: Ref<HTMLInputElement>;
}

export function NoteTitleInput({ ref, ...rest }: NoteTitleInputProps) {
  return <input ref={ref} className="note-title-input" {...rest} />;
}
