import { MeetingStatusBadge } from '../atoms/meeting-status-badge';
import './meeting-list-item.css';

export interface MeetingListItemProps {
  title: string;
  dateLabel: string;
  statusLabel: string;
  onOpen: () => void;
}

export function MeetingListItem({
  title,
  dateLabel,
  statusLabel,
  onOpen
}: MeetingListItemProps) {
  return (
    <button type="button" className="meeting-list-item" onClick={onOpen}>
      <span className="meeting-list-item__title">{title}</span>
      <span className="meeting-list-item__meta">
        <span>{dateLabel}</span>
        <MeetingStatusBadge label={statusLabel} />
      </span>
    </button>
  );
}
