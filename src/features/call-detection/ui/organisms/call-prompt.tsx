import { useEffect } from 'react';
import { useTheme } from '@/features/theme/hooks/use-theme';
import { useCallPrompt } from '../../hooks/use-call-prompt';
import {
  appNameFromSearch,
  callMeetingTitle,
  isDismissKey
} from '../../model/call-prompt';
import { callDetectionMessages } from '../../messages';
import { CallPromptCard } from '../molecules/call-prompt-card';
import './call-prompt.css';

const messages = callDetectionMessages.prompt;

const CARD_LABELS = {
  label: messages.label,
  question: messages.question,
  record: messages.record,
  notNow: messages.notNow,
  starting: messages.starting
} as const;

const TITLE_LABELS = {
  meetingTitle: callDetectionMessages.meetingTitle,
  unknownAppTitle: callDetectionMessages.unknownAppTitle
} as const;

/**
 * Call prompt (second window of this bundle, `?window=call-prompt&app=<name>`).
 * Rust shows it when another app has used the microphone for a few seconds and
 * hides it when that app stops, on "Record" or on "Not now". Escape means
 * "Not now"; Record is focused first, so Enter records.
 */
export function CallPrompt() {
  // Mirrors the persisted theme onto <html data-theme> for this window.
  useTheme();
  const appName = appNameFromSearch(window.location.search);
  const prompt = useCallPrompt();
  const title = messages.title(appName ?? messages.unknownApp);

  const handleRecord = () =>
    prompt.record(callMeetingTitle(appName, new Date(), TITLE_LABELS));
  const handleDismiss = prompt.dismiss;

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (
        isDismissKey({
          key: event.key,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          altKey: event.altKey,
          repeat: event.repeat
        })
      ) {
        event.preventDefault();
        handleDismiss();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleDismiss]);

  return (
    <main className="call-prompt">
      <CallPromptCard
        title={title}
        labels={CARD_LABELS}
        isPending={prompt.isPending}
        errorMessage={prompt.hasFailed ? messages.failed : null}
        onRecord={handleRecord}
        onDismiss={handleDismiss}
      />
    </main>
  );
}
