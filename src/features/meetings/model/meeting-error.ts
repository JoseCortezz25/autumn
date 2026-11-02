import { ERROR_CODES } from '@/shared/ipc/contracts';
import { toAppError } from '@/shared/ipc/app-error';
import { meetingMessages } from '../messages';

/**
 * Recording failures: Rust messages for validation and microphone permission
 * (both written to be shown), recording copy for everything else.
 */
export function userFacingRecordingError(error: unknown): string {
  const appError = toAppError(error);
  return appError.code === ERROR_CODES.validationFailed ||
    appError.code === ERROR_CODES.permissionDenied
    ? appError.message
    : meetingMessages.recording.failed;
}
