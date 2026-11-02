import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@/shared/ui/atoms/button';
import { formatNoteTimestamp } from '@/features/notes/model/format-timestamp';
import { MeetingListItem } from '../molecules/meeting-list-item';
import { CreateMeetingDialog } from './create-meeting-dialog';
import { MeetingDetail } from './meeting-detail';
import { useMeetingList } from '../../hooks/use-meeting-list';
import { userFacingMeetingError } from '../../model/meeting-error';
import { meetingMessages } from '../../messages';
import './meetings-view.css';

export interface MeetingsViewProps {
  /** Renders the shared note editor for a note id (the app's note workspace). */
  renderNote: (noteId: string) => ReactNode;
  /** A meeting changed its note (create, rename or delete): refresh the note list. */
  onNotesChanged: () => void;
}

/** The Meetings section: a list of meetings, and one meeting page at a time. */
export function MeetingsView({
  renderNote,
  onNotesChanged
}: MeetingsViewProps) {
  const list = useMeetingList();
  const [selectedMeetingId, setSelectedMeetingId] = useState<string | null>(
    null
  );
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);

  async function handleCreate(title: string) {
    setIsCreating(true);
    setCreateError(null);
    try {
      const meeting = await list.create(title);
      setIsCreateOpen(false);
      setSelectedMeetingId(meeting.id);
      onNotesChanged();
    } catch (error: unknown) {
      setCreateError(userFacingMeetingError(error));
    } finally {
      setIsCreating(false);
    }
  }

  async function handleDelete(meetingId: string) {
    setSelectedMeetingId(null);
    setErrorMessage(null);
    try {
      await list.remove(meetingId);
      onNotesChanged();
    } catch (error: unknown) {
      setErrorMessage(userFacingMeetingError(error));
    }
  }

  return (
    <div className="meetings-view">
      <div className="meetings-view__inner">
        {errorMessage ? (
          <p className="meetings-view__error" role="alert">
            {errorMessage}
          </p>
        ) : null}
        {selectedMeetingId ? (
          <MeetingDetail
            key={selectedMeetingId}
            meetingId={selectedMeetingId}
            renderNote={renderNote}
            onBack={() => setSelectedMeetingId(null)}
            onDelete={meetingId => void handleDelete(meetingId)}
            onNotesChanged={onNotesChanged}
          />
        ) : (
          <>
            <header className="meetings-view__header">
              <h1 className="meetings-view__heading">
                {meetingMessages.list.heading}
              </h1>
              <Button
                variant="primary"
                size="sm"
                icon="plus"
                onClick={() => setIsCreateOpen(true)}
              >
                {meetingMessages.list.newMeeting}
              </Button>
            </header>
            {list.isLoading ? (
              <p className="meetings-view__empty">
                {meetingMessages.list.loading}
              </p>
            ) : list.meetings.length === 0 ? (
              <p className="meetings-view__empty">
                {meetingMessages.list.empty}
              </p>
            ) : (
              <ul className="meetings-view__list">
                {list.meetings.map(meeting => (
                  <li key={meeting.id}>
                    <MeetingListItem
                      title={meeting.title}
                      dateLabel={formatNoteTimestamp(
                        meeting.createdAt,
                        Date.now()
                      )}
                      statusLabel={
                        meetingMessages.list.statusLabels[meeting.status]
                      }
                      onOpen={() => setSelectedMeetingId(meeting.id)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
      {isCreateOpen ? (
        <CreateMeetingDialog
          errorMessage={createError}
          isSubmitting={isCreating}
          onSubmit={title => void handleCreate(title)}
          onClose={() => setIsCreateOpen(false)}
        />
      ) : null}
    </div>
  );
}
