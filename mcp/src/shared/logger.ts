/**
 * stderr-only logger: stdout carries the MCP protocol. Never pass note
 * content or titles here; log ids, tool names, and error codes only.
 */
const IS_QUIET = process.env.NODE_ENV === 'test';

export function logInfo(message: string): void {
  if (IS_QUIET) {
    return;
  }
  process.stderr.write(`[notacion-mcp] ${message}\n`);
}

export function logError(message: string): void {
  process.stderr.write(`[notacion-mcp] error: ${message}\n`);
}
