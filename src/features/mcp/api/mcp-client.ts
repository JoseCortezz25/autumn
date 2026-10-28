import { ipcInvoke } from '@/shared/ipc/client';
import type { McpSetupDto } from './mcp.contracts';

/** Sidecar location, database path and tool manifest for the setup screen. */
export function getMcpSetup(): Promise<McpSetupDto> {
  return ipcInvoke<McpSetupDto>('get_mcp_setup');
}
