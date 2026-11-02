import { MEETING_STATUSES } from './api/meeting.contracts';
import type { MeetingStatus } from './api/meeting.contracts';

export const meetingMessages = {
  railLabel: 'Meetings',
  sectionsLabel: 'Meeting sections',
  list: {
    heading: 'Meetings',
    newMeeting: 'New meeting',
    empty: 'No meetings yet.',
    loading: 'Loading meetings…',
    statusLabels: {
      [MEETING_STATUSES.draft]: 'Draft',
      [MEETING_STATUSES.recording]: 'Recording',
      [MEETING_STATUSES.ended]: 'Ended'
    } satisfies Record<MeetingStatus, string>,
    createdOn: (formatted: string) => `Created ${formatted}`
  },
  createDialog: {
    title: 'New meeting',
    nameLabel: 'Title',
    placeholder: 'Meeting title',
    confirm: 'Create'
  },
  detail: {
    back: 'Back to meetings',
    titleLabel: 'Meeting title',
    delete: 'Delete meeting',
    loading: 'Loading meeting…',
    unavailable: 'This meeting could not be loaded.',
    tabs: {
      transcript: 'Transcript',
      notes: 'Notes'
    },
    transcript: {
      label: 'Transcript',
      empty: 'No transcript yet'
    },
    notesMissing: 'The notes for this meeting were deleted.'
  },
  deleteDialog: {
    title: 'Delete meeting?',
    description: (title: string) =>
      `"${title}" and its notes will be deleted. This cannot be undone.`,
    confirm: 'Delete'
  }
} as const;
