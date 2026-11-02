import { useState } from 'react';
import type { ReactNode } from 'react';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { ConfirmDialog } from '@/shared/ui/molecules/confirm-dialog';
import { SegmentedControl } from '@/shared/ui/molecules/segmented-control';
import { formatNoteTimestamp } from '@/features/notes/model/format-timestamp';
import { MeetingStatusBadge } from '../atoms/meeting-status-badge';
import { MeetingTitleInput } from '../atoms/meeting-title-input';
import { TranscriptPanel } from './transcript-panel';
import { useMeeting } from '../../hooks/use-meeting';
import { MAX_MEETING_TITLE_CHARS } from '../../api/meeting.contracts';
import { toTranscriptLines } from '../../model/transcript-view';
import { userFacingMeetingError } from '../../model/meeting-error';
import { meetingMessages } from '../../messages';
import './meeting-detail.css';

export const MEETING_TABS = {
  transcript: 'transcript',
  notes: 'notes'
} as const;

export type MeetingTab = (typeof MEETING_TABS)[keyof typeof MEETING_TABS];

export interface MeetingDetailProps {
  meetingId: string;
  /** Renders the shared note editor for the meeting's manual-notes note. */
  renderNote: (noteId: string) => ReactNode;
  onBack: () => void;
  onDelete: (meetingId: string) => void;
  onNotesChanged: () => void;
}

/** One meeting: editable title, Transcript and Notes sections. */
export function MeetingDetail({
  meetingId,
  renderNote,
  onBack,
  onDelete,
  onNotesChanged
}: MeetingDetailProps) {
  const meeting = useMeeting(meetingId);
  const [tab, setTab] = useState<MeetingTab>(MEETING_TABS.transcript);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const detail = meeting.detail;

  if (!detail) {
    return (
      <div className="meeting-detail">
        <header className="meeting-detail__header">
          <IconButton
            icon="chevronLeft"
            label={meetingMessages.detail.back}
            onClick={onBack}
          />
        </header>
        <p className="meeting-detail__notice" role="status">
          {meeting.isLoading
            ? meetingMessages.detail.loading
            : meetingMessages.detail.unavailable}
        </p>
      </div>
    );
  }

  const { meeting: stored } = detail;
  const statusLabel = meetingMessages.list.statusLabels[stored.status];

  async function commitTitle(value: string) {
    const title = value.trim();
    if (title === '' || title === stored.title) {
      return;
    }
    try {
      await meeting.rename(title);
      setErrorMessage(null);
      onNotesChanged();
    } catch (error: unknown) {
      setErrorMessage(userFacingMeetingError(error));
      void meeting.refresh().catch(() => undefined);
    }
  }

  return (
    <div className="meeting-detail">
      <header className="meeting-detail__header">
        <IconButton
          icon="chevronLeft"
          label={meetingMessages.detail.back}
          onClick={onBack}
        />
        <MeetingTitleInput
          key={`${stored.id}:${stored.version}`}
          label={meetingMessages.detail.titleLabel}
          initialValue={stored.title}
          maxLength={MAX_MEETING_TITLE_CHARS}
          onCommit={value => void commitTitle(value)}
        />
        <MeetingStatusBadge label={statusLabel} />
        <IconButton
          icon="trash"
          label={meetingMessages.detail.delete}
          onClick={() => setIsConfirmingDelete(true)}
        />
      </header>
      <p className="meeting-detail__meta">
        {meetingMessages.list.createdOn(
          formatNoteTimestamp(stored.createdAt, Date.now())
        )}
      </p>
      {errorMessage ? (
        <p className="meeting-detail__notice" role="alert">
          {errorMessage}
        </p>
      ) : null}
      <SegmentedControl<MeetingTab>
        options={[
          {
            value: MEETING_TABS.transcript,
            label: meetingMessages.detail.tabs.transcript
          },
          {
            value: MEETING_TABS.notes,
            label: meetingMessages.detail.tabs.notes
          }
        ]}
        value={tab}
        ariaLabel={meetingMessages.sectionsLabel}
        onChange={setTab}
      />
      <div
        className="meeting-detail__panel"
        hidden={tab !== MEETING_TABS.transcript}
      >
        <TranscriptPanel
          lines={toTranscriptLines(detail.segments)}
          label={meetingMessages.detail.transcript.label}
          emptyLabel={meetingMessages.detail.transcript.empty}
        />
      </div>
      <div
        className="meeting-detail__panel meeting-detail__panel--notes"
        hidden={tab !== MEETING_TABS.notes}
      >
        {stored.noteId ? (
          renderNote(stored.noteId)
        ) : (
          <p className="meeting-detail__notice">
            {meetingMessages.detail.notesMissing}
          </p>
        )}
      </div>
      <ConfirmDialog
        isOpen={isConfirmingDelete}
        title={meetingMessages.deleteDialog.title}
        description={meetingMessages.deleteDialog.description(stored.title)}
        confirmLabel={meetingMessages.deleteDialog.confirm}
        isDanger
        onConfirm={() => {
          setIsConfirmingDelete(false);
          onDelete(meetingId);
        }}
        onCancel={() => setIsConfirmingDelete(false)}
      />
    </div>
  );
}
