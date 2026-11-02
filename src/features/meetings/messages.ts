import { TRANSCRIPTION_ERROR_CODES } from './api/transcription.contracts';

export const meetingMessages = {
  defaultTitle: 'Untitled meeting',
  treeLabel: 'Meeting',
  sidebar: {
    newMeeting: 'New meeting'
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
    record: 'Record',
    pause: 'Pause',
    resume: 'Resume',
    stop: 'Stop',
    mute: 'Mute',
    unmute: 'Unmute',
    openPopup: 'Open floating controls'
  },
  popup: {
    label: 'Meeting controls',
    level: 'Microphone level',
    openFailed: 'The floating controls could not be opened.',
    failed: 'The meeting could not be updated.',
    shortcuts: {
      pause: 'Space',
      mute: 'M'
    },
    withShortcut: (label: string, shortcut: string) => `${label} (${shortcut})`
  },
  transcript: {
    label: 'Transcript',
    beforeStop: 'The transcript will appear here after you stop the recording.',
    noSpeech: 'No speech was found in this recording.'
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
  detail: {
    loading: 'Loading meeting…',
    unavailable: 'This meeting could not be loaded.'
  },
  recording: {
    failed: 'The recording could not be saved. Please try again.'
  }
} as const;
