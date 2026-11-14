export const callDetectionMessages = {
  prompt: {
    label: 'Call detected',
    /** Used when the app on the call cannot be named. */
    unknownApp: 'another app',
    title: (appName: string) => `Call detected in ${appName}`,
    question: 'Record this call?',
    record: 'Record',
    notNow: 'Not now',
    starting: 'Starting…',
    failed: 'The recording could not start.'
  },
  /** Title of the meeting note created for a detected call. */
  meetingTitle: (appName: string, when: string) => `${appName} call · ${when}`,
  unknownAppTitle: (when: string) => `Call · ${when}`
} as const;
