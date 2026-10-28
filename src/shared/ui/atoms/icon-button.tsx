import type { ButtonHTMLAttributes, Ref } from 'react';
import { Icon } from './icon';
import type { IconName } from './icon';
import './icon-button.css';

export interface IconButtonProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'children'
> {
  icon: IconName;
  /** Accessible name; also shown as a tooltip. */
  label: string;
  size?: 'sm' | 'md';
  ref?: Ref<HTMLButtonElement>;
}

export function IconButton({
  icon,
  label,
  size = 'md',
  className,
  type = 'button',
  ref,
  ...rest
}: IconButtonProps) {
  const classes = ['ui-icon-button', `ui-icon-button--${size}`];
  if (className) {
    classes.push(className);
  }
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={classes.join(' ')}
      {...rest}
    >
      <Icon name={icon} size={size === 'sm' ? 14 : 16} />
    </button>
  );
}
