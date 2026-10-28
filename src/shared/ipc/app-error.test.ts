import { describe, expect, it } from 'vitest';
import { AppError, hasErrorCode, toAppError } from './app-error';

describe('toAppError', () => {
  it('keeps structured DTO fields from a Rust rejection', () => {
    const error = toAppError({
      code: 'conflict',
      message: 'changed',
      retryable: true,
      requestId: 'r1'
    });
    expect(error).toBeInstanceOf(AppError);
    expect(error.code).toBe('conflict');
    expect(error.requestId).toBe('r1');
    expect(hasErrorCode(error, 'conflict')).toBe(true);
  });

  it('wraps strings and unknown values as internal errors', () => {
    expect(toAppError('boom').code).toBe('internal_error');
    expect(toAppError('boom').message).toBe('boom');
    expect(toAppError(new Error('x')).message).toBe('x');
    expect(hasErrorCode('nope', 'conflict')).toBe(false);
  });
});
