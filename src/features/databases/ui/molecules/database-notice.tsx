import { IconButton } from '@/shared/ui/atoms/icon-button';
import { Icon } from '@/shared/ui/atoms/icon';
import { sharedMessages } from '@/shared/i18n/messages';

export interface DatabaseNoticeProps {
  message: string;
  onDismiss: () => void;
}

export function DatabaseNotice({ message, onDismiss }: DatabaseNoticeProps) {
  return (
    <div className="database-notice" role="alert">
      <Icon name="alert" size={14} />
      <span>{message}</span>
      <IconButton
        icon="close"
        size="sm"
        label={sharedMessages.actions.dismiss}
        onClick={onDismiss}
      />
    </div>
  );
}
