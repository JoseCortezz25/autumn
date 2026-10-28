import { SQLiteError } from 'bun:sqlite';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { AppError } from '../shared/app-error';
import { logError, logInfo } from '../shared/logger';

/** Converts any thrown value into a safe `AppError` (no SQL, paths, or content). */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }
  if (error instanceof SQLiteError) {
    logError(`storage failure (${error.code ?? 'unknown'})`);
    return AppError.storage('The local database operation failed.');
  }
  logError(
    `unexpected failure (${error instanceof Error ? error.name : typeof error})`
  );
  return AppError.internal('An unexpected error occurred.');
}

function successResult(data: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    structuredContent: data
  };
}

function errorResult(error: AppError): CallToolResult {
  const payload = {
    error: {
      code: error.code,
      message: error.message,
      retryable: error.isRetryable
    }
  };
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
    isError: true
  };
}

/**
 * Runs a tool body and maps the outcome to an MCP result. Expected failures
 * become `isError: true` results carrying the app's stable error codes.
 */
export function runTool(
  toolName: string,
  body: () => Record<string, unknown>
): CallToolResult {
  try {
    const result = successResult(body());
    logInfo(`${toolName} ok`);
    return result;
  } catch (error) {
    const appError = toAppError(error);
    logInfo(`${toolName} failed with ${appError.code}`);
    return errorResult(appError);
  }
}
