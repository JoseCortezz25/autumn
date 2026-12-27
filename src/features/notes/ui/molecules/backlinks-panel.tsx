import { useState } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import { NoteIconGlyph } from '../atoms/note-icon-glyph';
import './backlinks-panel.css';

export interface BacklinkItem {
  noteId: string;
  title: string;
  icon?: string | null;
  iconColor?: string | null;
  snippet: string;
  linkCountLabel: string;
}

export interface BacklinksPanelProps {
  title: string;
  countLabel: string;
  emptyLabel: string;
  toggleLabel: (isCollapsed: boolean) => string;
  items: ReadonlyArray<BacklinkItem>;
  onOpenNote: (noteId: string) => void;
}

/** "Linked mentions": notes that reference this one, collapsible and quiet. */
export function BacklinksPanel({
  title,
  countLabel,
  emptyLabel,
  toggleLabel,
  items,
  onOpenNote
}: BacklinksPanelProps) {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const listId = 'backlinks-panel-list';
  return (
    <section className="backlinks" aria-label={title}>
      <button
        type="button"
        className="backlinks__header"
        aria-expanded={!isCollapsed}
        aria-controls={listId}
        title={toggleLabel(isCollapsed)}
        onClick={() => setIsCollapsed(value => !value)}
      >
        <Icon
          name="chevronRight"
          size={13}
          className={
            isCollapsed
              ? 'backlinks__chevron'
              : 'backlinks__chevron backlinks__chevron--open'
          }
        />
        <span className="backlinks__title">{title}</span>
        <span className="backlinks__count">{countLabel}</span>
      </button>
      {isCollapsed ? null : items.length === 0 ? (
        <p id={listId} className="backlinks__empty">
          {emptyLabel}
        </p>
      ) : (
        <ul id={listId} className="backlinks__list">
          {items.map(item => (
            <li key={item.noteId}>
              <button
                type="button"
                className="backlinks__item"
                onClick={() => onOpenNote(item.noteId)}
              >
                <span className="backlinks__item-head">
                  <NoteIconGlyph
                    icon={item.icon}
                    color={item.iconColor}
                    size={14}
                  />
                  <span className="backlinks__item-title">{item.title}</span>
                  {item.linkCountLabel ? (
                    <span className="backlinks__item-meta">
                      {item.linkCountLabel}
                    </span>
                  ) : null}
                </span>
                {item.snippet ? (
                  <span className="backlinks__snippet">{item.snippet}</span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
