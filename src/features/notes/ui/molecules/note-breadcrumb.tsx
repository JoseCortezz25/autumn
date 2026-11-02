import { BreadcrumbLink } from '../atoms/breadcrumb-link';
import {
  BREADCRUMB_KINDS,
  collapseNoteBreadcrumb
} from '../../model/note-breadcrumb';
import type {
  NoteBreadcrumbItem,
  NoteBreadcrumbSegment
} from '../../model/note-breadcrumb';
import './note-breadcrumb.css';

/** Visual separator between crumbs (punctuation, not copy). */
const SEPARATOR = '›';

export interface NoteBreadcrumbLabels {
  /** Accessible name of the navigation landmark. */
  navLabel: string;
  /** Visible text of the button that stands for hidden ancestors. */
  ellipsis: string;
  /** Accessible name of that button. */
  ellipsisLabel: string;
}

export interface NoteBreadcrumbProps {
  /** Ordered trail, root first, current note last. */
  items: ReadonlyArray<NoteBreadcrumbItem>;
  /** Opens the note with this id (ancestor crumbs only). */
  onSelect: (noteId: string) => void;
  labels: NoteBreadcrumbLabels;
}

function segmentKey(segment: NoteBreadcrumbSegment, index: number): string {
  return segment.kind === 'ellipsis'
    ? `ellipsis-${index}`
    : `${segment.item.kind}-${segment.item.noteId}-${index}`;
}

function renderCrumb(
  item: NoteBreadcrumbItem,
  isCurrent: boolean,
  onSelect: (noteId: string) => void
) {
  if (isCurrent) {
    return (
      <span className="note-breadcrumb__current" aria-current="page">
        {item.label}
      </span>
    );
  }
  if (item.kind === BREADCRUMB_KINDS.database) {
    return <span className="note-breadcrumb__database">{item.label}</span>;
  }
  return (
    <BreadcrumbLink label={item.label} onClick={() => onSelect(item.noteId)} />
  );
}

/**
 * Trail of ancestors above the note title. Ancestor crumbs open their note;
 * the current note is plain text with `aria-current`. Long trails show the
 * root, the last two items and a disabled ellipsis whose title lists the full
 * path. Renders nothing for a top-level note (no ancestors).
 */
export function NoteBreadcrumb({
  items,
  onSelect,
  labels
}: NoteBreadcrumbProps) {
  if (items.length < 2) {
    return null;
  }

  const fullPath = items.map(item => item.label).join(` ${SEPARATOR} `);
  const segments = collapseNoteBreadcrumb(items);
  const lastIndex = segments.length - 1;

  return (
    <nav className="note-breadcrumb" aria-label={labels.navLabel}>
      <ol className="note-breadcrumb__list">
        {segments.map((segment, index) => (
          <li
            key={segmentKey(segment, index)}
            className="note-breadcrumb__item"
          >
            {segment.kind === 'ellipsis' ? (
              <BreadcrumbLink
                label={labels.ellipsis}
                disabled
                title={fullPath}
                ariaLabel={labels.ellipsisLabel}
              />
            ) : (
              renderCrumb(segment.item, index === lastIndex, onSelect)
            )}
            {index === lastIndex ? null : (
              <span className="note-breadcrumb__separator" aria-hidden="true">
                {SEPARATOR}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
