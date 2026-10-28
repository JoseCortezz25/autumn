import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { DatabaseStartupError, openDatabase } from './db/connection';
import { resolveDatabasePath } from './db/database-path';
import { logError, logInfo } from './shared/logger';
import { createServer, SERVER_VERSION } from './tools/create-server';
import {
  buildManifest,
  MANIFEST_FLAG,
  serializeManifest
} from './tools/tool-manifest';

async function main(): Promise<void> {
  const database = openDatabase(resolveDatabasePath());
  const server = createServer(database);

  const shutdown = (): void => {
    void server.close().finally(() => {
      database.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await server.connect(new StdioServerTransport());
  logInfo(`notacion MCP server ${SERVER_VERSION} ready on stdio`);
}

/** `notacion-mcp --manifest` prints the tool manifest and never opens the database. */
function printManifest(): void {
  process.stdout.write(serializeManifest(buildManifest()));
}

if (process.argv.slice(2).includes(MANIFEST_FLAG)) {
  printManifest();
} else {
  main().catch((error: unknown) => {
    if (error instanceof DatabaseStartupError) {
      logError(error.message);
    } else {
      logError(
        `failed to start: ${error instanceof Error ? error.message : String(error)}`
      );
    }
    process.exit(1);
  });
}
