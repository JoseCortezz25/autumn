import { useCallback, useEffect, useRef, useState } from 'react';
import { getMcpSetup } from '../api/mcp-client';
import type { McpSetupDto } from '../api/mcp.contracts';

export type McpSetupStatus = 'loading' | 'ready' | 'error';

export interface McpSetupState {
  setup: McpSetupDto | null;
  status: McpSetupStatus;
  /** Re-reads the setup (for example after `pnpm mcp:build`). */
  reload: () => void;
}

/** Loads the MCP setup once per mount; stale responses are dropped. */
export function useMcpSetup(): McpSetupState {
  const [setup, setSetup] = useState<McpSetupDto | null>(null);
  const [status, setStatus] = useState<McpSetupStatus>('loading');
  const [attempt, setAttempt] = useState(0);
  const tokenRef = useRef(0);

  useEffect(() => {
    const token = ++tokenRef.current;
    getMcpSetup()
      .then(next => {
        if (token === tokenRef.current) {
          setSetup(next);
          setStatus('ready');
        }
      })
      .catch(() => {
        if (token === tokenRef.current) {
          setStatus('error');
        }
      });
    return () => {
      tokenRef.current += 1;
    };
  }, [attempt]);

  const reload = useCallback(() => setAttempt(value => value + 1), []);

  return { setup, status, reload };
}
