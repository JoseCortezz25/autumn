import { ERROR_CODES, isAppErrorDto } from './contracts';
import type { AppErrorDto } from './contracts';

/** Normalized IPC failure. Always thrown by `ipcInvoke`, whatever was rejected. */
export class AppError extends Error implements AppErrorDto {
  readonly code: string;
  readonly retryable: boolean;
  readonly requestId: string;

  constructor(dto: AppErrorDto) {
    super(dto.message);
    this.name = 'AppError';
    this.code = dto.code;
    this.retryable = dto.retryable;
    this.requestId = dto.requestId;
  }
}

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }
  if (isAppErrorDto(error)) {
    return new AppError(error);
  }
  return new AppError({
    code: ERROR_CODES.internalError,
    message: error instanceof Error ? error.message : String(error),
    retryable: false,
    requestId: ''
  });
}

export function hasErrorCode(error: unknown, code: string): boolean {
  return error instanceof AppError && error.code === code;
}
