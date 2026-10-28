/** Stable public error codes emitted by the Rust core (`AppErrorDto.code`). */
export const ERROR_CODES = {
  validationFailed: 'validation_failed',
  notFound: 'not_found',
  conflict: 'conflict',
  permissionDenied: 'permission_denied',
  storageError: 'storage_error',
  internalError: 'internal_error'
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export interface AppErrorDto {
  code: string;
  message: string;
  retryable: boolean;
  requestId: string;
}

export function isAppErrorDto(value: unknown): value is AppErrorDto {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.code === 'string' &&
    typeof candidate.message === 'string' &&
    typeof candidate.retryable === 'boolean' &&
    typeof candidate.requestId === 'string'
  );
}

export function isErrorCode(value: string): value is ErrorCode {
  return (Object.values(ERROR_CODES) as string[]).includes(value);
}
