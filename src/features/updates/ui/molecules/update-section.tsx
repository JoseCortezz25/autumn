import { Button } from '@/shared/ui/atoms/button';
import type {
  AvailableUpdate,
  UpdateDownloadProgress,
  UpdateStatus
} from '../../model/update-state';
import { UPDATE_STATUSES } from '../../model/update-state';
import { updateMessages } from '../../messages';
import './update-section.css';

export interface UpdateSectionProps {
  currentVersion: string | null;
  status: UpdateStatus;
  availableUpdate: AvailableUpdate | null;
  progress: UpdateDownloadProgress | null;
  errorMessage: string | null;
  onCheckForUpdates: () => void;
  onInstallUpdate: () => void;
}

export function UpdateSection({
  currentVersion,
  status,
  availableUpdate,
  progress,
  errorMessage,
  onCheckForUpdates,
  onInstallUpdate
}: UpdateSectionProps) {
  const isChecking = status === UPDATE_STATUSES.checking;
  const isDownloading = status === UPDATE_STATUSES.downloading;
  const isNotConfigured = status === UPDATE_STATUSES.notConfigured;
  const isBusy = isChecking || isDownloading;

  const statusText = (() => {
    if (isChecking) {
      return updateMessages.checking;
    }
    if (isDownloading) {
      return progress?.percent !== null && progress?.percent !== undefined
        ? updateMessages.installingWithPercent(progress.percent)
        : updateMessages.installing;
    }
    if (status === UPDATE_STATUSES.available && availableUpdate) {
      return updateMessages.available(availableUpdate.version);
    }
    if (status === UPDATE_STATUSES.upToDate && currentVersion) {
      return updateMessages.upToDate(currentVersion);
    }
    if (isNotConfigured) {
      return updateMessages.notConfigured;
    }
    if (status === UPDATE_STATUSES.error) {
      return errorMessage ?? updateMessages.checkFailed;
    }
    return currentVersion
      ? updateMessages.currentVersion(currentVersion)
      : null;
  })();

  return (
    <div className="update-section">
      <div className="update-section__actions">
        <Button
          size="sm"
          icon="refresh"
          disabled={isBusy || isNotConfigured}
          onClick={onCheckForUpdates}
        >
          {updateMessages.checkAction}
        </Button>
        {status === UPDATE_STATUSES.available && availableUpdate ? (
          <Button
            size="sm"
            variant="primary"
            icon="download"
            disabled={isBusy}
            onClick={onInstallUpdate}
          >
            {updateMessages.installAction}
          </Button>
        ) : null}
      </div>
      {statusText ? (
        <p
          className={
            status === UPDATE_STATUSES.error
              ? 'update-section__status update-section__status--error'
              : 'update-section__status'
          }
          aria-live="polite"
        >
          {statusText}
        </p>
      ) : null}
    </div>
  );
}
