/** Stable public error codes shared with the Tauri app (`AppErrorDto.code`). */
export const ERROR_CODE = {
  validationFailed: 'validation_failed',
  notFound: 'not_found',
  conflict: 'conflict',
  permissionDenied: 'permission_denied',
  storageError: 'storage_error',
  internalError: 'internal_error'
} as const;

export type ErrorCode = (typeof ERROR_CODE)[keyof typeof ERROR_CODE];

const RETRYABLE_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  ERROR_CODE.storageError,
  ERROR_CODE.conflict
]);

/**
 * Expected application failure. `message` is safe to return to the caller:
 * it never contains SQL, file paths, or note content.
 */
export class AppError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'AppError';
    this.code = code;
  }

  get isRetryable(): boolean {
    return RETRYABLE_CODES.has(this.code);
  }

  static validation(message: string): AppError {
    return new AppError(ERROR_CODE.validationFailed, message);
  }

  static notFound(message: string): AppError {
    return new AppError(ERROR_CODE.notFound, message);
  }

  static conflict(message: string): AppError {
    return new AppError(ERROR_CODE.conflict, message);
  }

  static storage(message: string): AppError {
    return new AppError(ERROR_CODE.storageError, message);
  }

  static internal(message: string): AppError {
    return new AppError(ERROR_CODE.internalError, message);
  }
}
