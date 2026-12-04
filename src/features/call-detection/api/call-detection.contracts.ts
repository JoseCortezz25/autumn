/** Wire contracts mirroring `src-tauri/src/features/call_detection/dto.rs`. */
export interface CallDetectionSettingDto {
  isEnabled: boolean;
}

/** The meeting created by "Record" on the call prompt. */
export interface CallMeetingDto {
  meetingId: string;
  /** The new note that hosts the meeting's block. */
  noteId: string;
  isRecording: boolean;
  /** Why the recording did not start, when it did not. */
  errorMessage: string | null;
}

/** Sent to the main window after "Record": open the meeting note. */
export const CALL_MEETING_CREATED_EVENT = 'call-meeting-created';
