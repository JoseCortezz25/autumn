import type { Ref } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import { NoteTitleInput } from '../atoms/note-title-input';
import type { NoteTitleInputProps } from '../atoms/note-title-input';
import './note-page-header.css';

export interface NotePageHeaderProps {
  /** Page icon shown in the tile above the title. */
  icon: IconName;
  titleRef: Ref<HTMLTextAreaElement>;
  titleProps: Omit<NoteTitleInputProps, 'ref'>;
  /** Creation date under the title: visible text and ISO `dateTime`. */
  created?: { label: string; dateTime: string };
}

/** The page header shared by every note: icon tile, editable title, creation date. */
export function NotePageHeader({
  icon,
  titleRef,
  titleProps,
  created
}: NotePageHeaderProps) {
  return (
    <div className="note-page-header">
      <div className="workspace__icon" aria-hidden="true">
        <Icon name={icon} size={26} />
      </div>
      <NoteTitleInput ref={titleRef} {...titleProps} />
      {created ? (
        <time className="note-page-header__created" dateTime={created.dateTime}>
          {created.label}
        </time>
      ) : null}
    </div>
  );
}
