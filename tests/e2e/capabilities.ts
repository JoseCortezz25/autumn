import { readFileSync } from 'node:fs';

const MAIN_WINDOW_CAPABILITY = new URL(
  '../../src-tauri/capabilities/default.json',
  import.meta.url
);

function readPermissions(): string[] {
  const capability: unknown = JSON.parse(
    readFileSync(MAIN_WINDOW_CAPABILITY, 'utf8')
  );
  if (
    typeof capability !== 'object' ||
    capability === null ||
    !('permissions' in capability) ||
    !Array.isArray(capability.permissions)
  ) {
    throw new Error('capabilities/default.json has no permissions list');
  }
  const permissions: ReadonlyArray<unknown> = capability.permissions;
  return permissions.filter(permission => typeof permission === 'string');
}

/**
 * The IPC command a permission grants: `allow-list-notes` → `list_notes`,
 * `core:window:allow-close` → `plugin:window|close`.
 */
function commandOf(permission: string): string | null {
  const match = /^(?:(?:core:)?([a-z-]+):)?allow-([a-z-]+)$/.exec(permission);
  if (!match) {
    return null;
  }
  const command = match[2].replaceAll('-', '_');
  return match[1] ? `plugin:${match[1]}|${command}` : command;
}

/**
 * Commands the real app lets the `main` window call. The mock refuses the
 * rest, as Tauri does, so a missing permission fails a test instead of only
 * the packaged app.
 */
export function readGrantedCommands(): ReadonlySet<string> {
  return new Set(
    readPermissions()
      .map(commandOf)
      .filter(command => command !== null)
  );
}
