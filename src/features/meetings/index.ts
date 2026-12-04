/** Public surface of the meetings feature for the app shell and the notes editor. */
export { createMeeting, deleteMeeting } from './api/meeting-client';
export { mountMeetingBlock } from './ui/mount-meeting-block';
export { meetingMarker, parseMeetingMarkerLine } from './model/meeting-marker';
export { meetingMessages } from './messages';
