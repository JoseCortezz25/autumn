import './meeting-status-badge.css';

export interface MeetingStatusBadgeProps {
  label: string;
}

export function MeetingStatusBadge({ label }: MeetingStatusBadgeProps) {
  return <span className="meeting-status-badge">{label}</span>;
}
