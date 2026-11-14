import { useId } from 'react';
import { Button } from '@/shared/ui/atoms/button';
import { Icon } from '@/shared/ui/atoms/icon';
import './call-prompt-card.css';

export interface CallPromptCardLabels {
  label: string;
  question: string;
  record: string;
  notNow: string;
  starting: string;
}

export interface CallPromptCardProps {
  /** Already-composed heading ("Call detected in Zoom"). */
  title: string;
  labels: CallPromptCardLabels;
  isPending: boolean;
  /** Shown under the question when the last action failed. */
  errorMessage: string | null;
  onRecord: () => void;
  onDismiss: () => void;
}

/**
 * The "record this call?" card: icon, heading, question, and the Not now /
 * Record actions. Record is the default button (focused first).
 */
export function CallPromptCard({
  title,
  labels,
  isPending,
  errorMessage,
  onRecord,
  onDismiss
}: CallPromptCardProps) {
  const titleId = useId();
  const descriptionId = useId();
  return (
    <section
      className="call-prompt-card"
      role="alertdialog"
      aria-label={labels.label}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
    >
      <div className="call-prompt-card__body">
        <span className="call-prompt-card__icon" aria-hidden="true">
          <Icon name="videoCall" size={18} />
        </span>
        <div className="call-prompt-card__text">
          <h1 className="call-prompt-card__title" id={titleId}>
            {title}
          </h1>
          <p
            className={
              errorMessage === null
                ? 'call-prompt-card__question'
                : 'call-prompt-card__question call-prompt-card__question--error'
            }
            id={descriptionId}
            aria-live="polite"
          >
            {errorMessage ?? labels.question}
          </p>
        </div>
      </div>
      <div className="call-prompt-card__actions">
        <Button size="sm" variant="ghost" onClick={onDismiss}>
          {labels.notNow}
        </Button>
        <Button
          size="sm"
          variant="primary"
          icon="recordDot"
          autoFocus
          disabled={isPending}
          onClick={onRecord}
        >
          {isPending ? labels.starting : labels.record}
        </Button>
      </div>
    </section>
  );
}
