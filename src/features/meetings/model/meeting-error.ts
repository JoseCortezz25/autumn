import { ERROR_CODES } from '@/shared/ipc/contracts';
import { toAppError } from '@/shared/ipc/app-error';
import { getSharedErrorMessage } from '@/shared/i18n/messages';

/** Validation messages come from Rust; other codes map to shared copy. */
export function userFacingMeetingError(error: unknown): string {
  const appError = toAppError(error);
  return appError.code === ERROR_CODES.validationFailed
    ? appError.message
    : getSharedErrorMessage(appError.code);
}
