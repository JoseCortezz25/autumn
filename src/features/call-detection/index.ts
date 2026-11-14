/** Public surface of the call-detection feature for the app shell and entry. */
export { CallPrompt } from './ui/organisms/call-prompt';
export { useCallDetectionSetting } from './hooks/use-call-detection-setting';
export type { CallDetectionSettingControl } from './hooks/use-call-detection-setting';
export { useCallMeetingCreated } from './hooks/use-call-meeting-created';
export type { CallMeetingDto } from './api/call-detection.contracts';
