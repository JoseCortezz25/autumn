import { SQLiteError } from 'bun:sqlite';
import type {
  CallToolResult,
  ContentBlock
} from '@modelcontextprotocol/sdk/types.js';
import { AppError } from '../shared/app-error';
import { logError, logInfo } from '../shared/logger';

/** Rich tool result when a tool returns extra MCP content blocks (e.g. an image). */
export interface RichToolPayload {
  readonly structured: Record<string, unknown>;
  readonly content: ContentBlock[];
}

export function isRichToolPayload(value: unknown): value is RichToolPayload {
  return (
    typeof value === 'object' &&
    value !== null &&
    'structured' in value &&
    'content' in value &&
    Array.isArray((value as { content?: unknown }).content)
  );
}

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

function successResult(
  data: Record<string, unknown> | RichToolPayload
): CallToolResult {
  if (isRichToolPayload(data)) {
    return {
      content: [
        { type: 'text', text: JSON.stringify(data.structured, null, 2) },
        ...data.content
      ],
      structuredContent: data.structured
    };
  }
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
  body: () => Record<string, unknown> | RichToolPayload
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
