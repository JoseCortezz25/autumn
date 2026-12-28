import { sharedMessages } from '@/shared/i18n/messages';
import { Button } from '@/shared/ui/atoms/button';
import { Icon } from '@/shared/ui/atoms/icon';
import type {
  AvailableUpdate,
  UpdateDownloadProgress,
  UpdateStatus
} from '../../model/update-state';
import { UPDATE_STATUSES } from '../../model/update-state';
import { updateMessages } from '../../messages';
import { UpdateSection } from './update-section';
import './about-panel.css';

export const ABOUT_LINKS = {
  website: 'https://autumn-notes.vercel.app',
  github: 'https://github.com/JoseCortezz25/autumn',
  releases: 'https://github.com/JoseCortezz25/autumn/releases'
} as const;

export interface AboutPanelProps {
  currentVersion: string | null;
  status: UpdateStatus;
  availableUpdate: AvailableUpdate | null;
  progress: UpdateDownloadProgress | null;
  errorMessage: string | null;
  onCheckForUpdates: () => void;
  onInstallUpdate: () => void;
  onOpenExternalUrl: (url: string) => void;
}

export function AboutPanel({
  currentVersion,
  status,
  availableUpdate,
  progress,
  errorMessage,
  onCheckForUpdates,
  onInstallUpdate,
  onOpenExternalUrl
}: AboutPanelProps) {
  const showNotes =
    status === UPDATE_STATUSES.available &&
    availableUpdate !== null &&
    availableUpdate.notes !== null &&
    availableUpdate.notes.trim().length > 0;

  return (
    <div className="about-panel">
      <div className="about-panel__identity">
        <div className="about-panel__mark" aria-hidden="true">
          <Icon name="leaf" size={22} />
        </div>
        <div className="about-panel__meta">
          <div className="about-panel__title-row">
            <span className="about-panel__name">{sharedMessages.appName}</span>
            <span
              className="about-panel__version"
              aria-label={updateMessages.installedVersionLabel}
            >
              {currentVersion
                ? updateMessages.versionBadge(currentVersion)
                : updateMessages.versionUnknown}
            </span>
          </div>
          <p className="about-panel__tagline">{updateMessages.aboutTagline}</p>
        </div>
      </div>

      <div className="about-panel__section">
        <span className="about-panel__label">{updateMessages.label}</span>
        <UpdateSection
          currentVersion={currentVersion}
          status={status}
          availableUpdate={availableUpdate}
          progress={progress}
          errorMessage={errorMessage}
          onCheckForUpdates={onCheckForUpdates}
          onInstallUpdate={onInstallUpdate}
        />
        {showNotes ? (
          <div className="about-panel__notes">
            <span className="about-panel__notes-label">
              {updateMessages.releaseNotesLabel}
            </span>
            <p className="about-panel__notes-body">{availableUpdate.notes}</p>
          </div>
        ) : null}
      </div>

      <div className="about-panel__section">
        <span className="about-panel__label">{updateMessages.linksLabel}</span>
        <div className="about-panel__links">
          <Button
            size="sm"
            icon="link"
            onClick={() => onOpenExternalUrl(ABOUT_LINKS.website)}
          >
            {updateMessages.websiteLink}
          </Button>
          <Button
            size="sm"
            icon="code"
            onClick={() => onOpenExternalUrl(ABOUT_LINKS.github)}
          >
            {updateMessages.githubLink}
          </Button>
          <Button
            size="sm"
            icon="download"
            onClick={() => onOpenExternalUrl(ABOUT_LINKS.releases)}
          >
            {updateMessages.releasesLink}
          </Button>
        </div>
      </div>
    </div>
  );
}
