import { TRANSCRIPTION_ERROR_CODES } from './api/transcription.contracts';
import type { TrackRowLabels } from './model/meeting-tracks';

export const meetingMessages = {
  block: {
    label: (title: string) => `Meeting: ${title}`,
    title: 'Meeting title',
    renameFailed: 'The meeting title could not be saved.',
    loading: 'Loading meeting…',
    missing: 'Meeting not found. It was deleted; remove this line to clear it.',
    failed: 'This meeting could not be loaded.',
    notesLabel: 'Meeting notes',
    notesPlaceholder: 'Notes for this meeting…',
    notesConflict:
      'These notes changed somewhere else. Your text is kept here until you reload.',
    notesReload: 'Reload notes',
    notesTooLong: 'These notes are too long to save.',
    notesSaveFailed:
      'The meeting notes could not be saved. Keep typing to retry.',
    delete: 'Delete meeting',
    deleteTitle: 'Delete this meeting?',
    deleteDescription:
      'Its recording, transcript and notes are deleted for good. The line in the note stays and shows the meeting as missing.',
    deleteFailed: 'The meeting could not be deleted.',
    deleteWhileLive: 'Stop the recording before deleting the meeting.',
    duration: {
      seconds: (seconds: number) => `${seconds} s`,
      minutes: (minutes: number) => `${minutes} min`,
      hours: (hours: number, minutes: number) =>
        minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`
    }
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
    readyTitle: 'Record this meeting',
    readyHint:
      'Recording stays on this computer. You can pause, mute either side, or stop at any time.',
    kindLegend: 'Where is this meeting?',
    endedTitle: 'Recording ended',
    endedSummary: (duration: string, kind: string) => `${duration} · ${kind}`,
    starting: 'Starting…',
    tracksLabel: 'Audio tracks'
  },
  kinds: {
    inPerson: {
      label: 'In person',
      hint: 'Everyone is in the room. Records your microphone.'
    },
    virtual: {
      label: 'Virtual call',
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
    beforeStop: 'The transcript will appear here after you stop the recording.',
    noSpeech: 'No speech was found in this recording.',
    copy: 'Copy',
    copied: 'Copied',
    copySubject: 'transcript',
    copyFailed: 'The transcript could not be copied.'
  },
  transcription: {
    section: 'Transcription',
    start: 'Transcribe recording',
    startHint:
      'Transcribes this recording on this computer. The speech model downloads the first time only.',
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
    done: 'Transcription complete.',
    language: (code: string) => `Language: ${code}`,
    model: (name: string) => `Model: ${name}`,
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
