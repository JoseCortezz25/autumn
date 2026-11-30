import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';

/** Icon of a column type (wire string), or `title` for the title column. */
export function columnTypeIconName(type: string): IconName {
  switch (type) {
    case 'title':
      return 'typeTitle';
    case 'text':
      return 'typeText';
    case 'number':
      return 'typeNumber';
    case 'select':
      return 'typeSelect';
    case 'checkbox':
      return 'typeCheckbox';
    case 'date':
      return 'typeDate';
    case 'url':
      return 'link';
    case 'email':
      return 'typeEmail';
    case 'phone':
      return 'typePhone';
    case 'created_time':
    case 'last_edited_time':
      return 'typeClock';
    default:
      // A type written by a newer build.
      return 'info';
  }
}

export interface ColumnTypeIconProps {
  /** A column type wire string, or `title` for the title column. */
  type: string;
  size?: number;
}

export function ColumnTypeIcon({ type, size = 14 }: ColumnTypeIconProps) {
  return (
    <Icon
      name={columnTypeIconName(type)}
      size={size}
      className="database-type-icon"
      aria-hidden="true"
    />
  );
}
