import { Icon } from '@/shared/ui/atoms/icon';
import './status-pill.css';

export const STATUS_TONES = {
  ready: 'ready',
  problem: 'problem'
} as const;

export type StatusTone = (typeof STATUS_TONES)[keyof typeof STATUS_TONES];

export interface StatusPillProps {
  tone: StatusTone;
  label: string;
}

export function StatusPill({ tone, label }: StatusPillProps) {
  return (
    <span className={`status-pill status-pill--${tone}`}>
      <Icon name={tone === STATUS_TONES.ready ? 'check' : 'alert'} size={13} />
      {label}
    </span>
  );
}
