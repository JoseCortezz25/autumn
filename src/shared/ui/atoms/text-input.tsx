import type { InputHTMLAttributes, Ref } from 'react';
import './text-input.css';

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
  ref?: Ref<HTMLInputElement>;
}

export function TextInput({ className, ref, ...rest }: TextInputProps) {
  const classes = ['ui-text-input'];
  if (className) {
    classes.push(className);
  }
  return <input ref={ref} className={classes.join(' ')} {...rest} />;
}
