import { TRANSCRIPTION_ERROR_CODES } from './api/transcription.contracts';
import type { TrackRowLabels } from './model/meeting-tracks';

export const meetingMessages = {
  block: {
    label: (title: string) => `Meeting: ${title}`,
    title: 'Meeting title',
    renameFailed: 'The meeting title could not be saved.',
    loading: 'Loading meeting…',
    missing: 'Meeting not found',
    missingHint: 'It was deleted. Remove this line to clear it.',
    failed: 'This meeting could not be loaded.',
    actions: 'Meeting actions',
    collapse: 'Collapse meeting',
    expand: 'Expand meeting',
    notesLabel: 'Meeting notes',
    notesPlaceholder: 'Write notes for this meeting…',
    notesSaving: 'Saving…',
    notesConflict:
      'These notes changed somewhere else. Your text is kept here until you reload.',
    notesReload: 'Reload notes',
    notesTooLong: 'These notes are too long to save.',
    notesSaveFailed: 'Not saved yet. Keep typing to retry.',
    copyTranscript: 'Copy transcript',
    transcriptCopied: 'Transcript copied',
    delete: 'Delete meeting',
    deleteTitle: 'Delete this meeting?',
    deleteDescription:
      'Its recording, transcript and notes are deleted for good. The line in the note stays and shows the meeting as missing.',
    deleteFailed: 'The meeting could not be deleted.',
    deleteWhileLive: 'Stop the recording before deleting the meeting.',
    /** Marked on a collapsed block's row: its hidden body needs the user. */
    attention: {
      notes: 'Notes not saved',
      transcription: 'Transcription failed'
    },
    recordedAt: (date: string) => `Recorded ${date}`,
    duration: {
      seconds: (seconds: number) => `${seconds} s`,
      minutes: (minutes: number) => `${minutes} min`,
      hours: (hours: number, minutes: number) =>
        minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`
    },
    durationLabel: (duration: string) => `Recorded for ${duration}`
  },
  statusLabels: {
    draft: 'Draft',
    recording: 'Recording',
    paused: 'Paused',
    ended: 'Ended'
  },
  elapsedLabel: 'Elapsed time',
  sectionsLabel: 'Meeting sections',
  tabs: {
    notes: 'Notes',
    transcript: 'Transcript'
  },
  controls: {
    record: 'Start recording',
    pause: 'Pause',
    resume: 'Resume',
    stop: 'Stop recording',
    stopShort: 'Stop',
    mute: 'Mute microphone',
    unmute: 'Unmute microphone',
    muteSystem: 'Mute call audio',
    unmuteSystem: 'Unmute call audio'
  },
  panel: {
    label: 'Meeting recording',
    kindLegend: 'Where is this meeting?',
    starting: 'Starting…',
    tracksLabel: 'Audio tracks'
  },
  kinds: {
    inPerson: {
      label: 'In person',
      hint: 'Everyone is in the room. Records your microphone.'
    },
    virtual: {
      label: 'Virtual',
      hint: 'Teams, Meet, Zoom… Records your microphone and the call audio.'
    }
  },
  tracks: {
    microphone: {
      name: 'You',
      detail: 'Microphone'
    },
    system: {
      name: 'Others',
      detail: 'Call audio'
    },
    states: {
      ready: 'Ready',
      live: 'Live',
      muted: 'Muted',
      paused: 'Paused',
      unavailable: 'Not recorded',
      silent: 'No audio'
    },
    level: (name: string) => `${name} audio level`,
    unavailableShortHint: 'Allow call audio in System Settings.',
    unavailableHint:
      'Call audio needs permission. Allow notacion in System Settings › Privacy & Security › Screen & System Audio Recording, then start a new recording.',
    silentShortHint: 'No call audio. Check System Audio Recording.',
    silentHint:
      'No call audio detected — check that notacion (or your terminal in dev) is allowed under System Settings › Privacy & Security › Screen & System Audio Recording.'
  },
  popup: {
    label: 'Meeting controls',
    level: 'Audio level',
    expand: 'Show both tracks',
    collapse: 'Make smaller',
    failed: 'The meeting could not be updated.',
    shortcuts: {
      pause: 'Space',
      mute: 'M',
      muteSystem: 'S'
    },
    withShortcut: (label: string, shortcut: string) => `${label} (${shortcut})`
  },
  transcript: {
    label: 'Transcript',
    sources: {
      microphone: 'You',
      system: 'Others'
    },
    noSpeech: 'No speech was found in this recording.',
    copyFailed: 'The transcript could not be copied.'
  },
  transcription: {
    start: 'Transcribe recording',
    progress: 'Transcription progress',
    startHint:
      'Runs on this computer. The speech model downloads the first time only.',
    retry: 'Retry',
    cancel: 'Cancel',
    queued: 'Waiting for the current transcription',
    preparing: 'Preparing the transcription…',
    downloading: (model: string, percent: number) =>
      `Downloading the ${model} speech model… ${percent}%`,
    downloadedOf: (downloaded: number, total: number) =>
      `${downloaded} of ${total} MB`,
    loading: 'Loading the speech model…',
    transcribing: (percent: number) => `Transcribing… ${percent}%`,
    credit: (model: string, language: string | null) =>
      language === null
        ? `Transcribed with the ${model} model`
        : `Transcribed with the ${model} model, language ${language}`,
    failed: 'The transcription failed.',
    cancelled: 'The transcription was cancelled.',
    actionFailed: 'The transcription could not be updated. Please try again.',
    unknownModel: 'Speech model',
    models: {
      base: 'Base',
      small: 'Small',
      'large-v3-turbo': 'Large v3 Turbo'
    },
    errors: {
      [TRANSCRIPTION_ERROR_CODES.modelUnavailable]:
        'The speech model could not be loaded.',
      [TRANSCRIPTION_ERROR_CODES.downloadFailed]:
        'The speech model could not be downloaded. Check your connection and try again.',
      [TRANSCRIPTION_ERROR_CODES.audioUnreadable]:
        'The recording could not be read.',
      [TRANSCRIPTION_ERROR_CODES.transcriptionFailed]:
        'The recording could not be transcribed.',
      [TRANSCRIPTION_ERROR_CODES.storageError]:
        'The transcript could not be saved.',
      cancelled: 'The transcription was cancelled.'
    }
  },
  recording: {
    failed: 'The recording could not be saved. Please try again.'
  }
} as const;

/** Track row wording shared by the meeting note and the floating controls. */
export const meetingTrackRowLabels: TrackRowLabels = {
  sources: meetingMessages.tracks,
  states: meetingMessages.tracks.states,
  level: meetingMessages.tracks.level,
  mute: {
    microphone: {
      mute: meetingMessages.controls.mute,
      unmute: meetingMessages.controls.unmute
    },
    system: {
      mute: meetingMessages.controls.muteSystem,
      unmute: meetingMessages.controls.unmuteSystem
    }
  }
};
