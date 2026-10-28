import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { APP_IDENTIFIER, DATABASE_FILE_NAME } from '../shared/contract';

export const DATABASE_PATH_ENV = 'NOTACION_DB_PATH';

export interface DatabasePathEnvironment {
  platform: NodeJS.Platform;
  homeDirectory: string;
  variables: Record<string, string | undefined>;
}

function currentEnvironment(): DatabasePathEnvironment {
  return {
    platform: process.platform,
    homeDirectory: homedir(),
    variables: process.env
  };
}

function nonEmpty(value: string | undefined): string | undefined {
  return value !== undefined && value.trim() !== '' ? value : undefined;
}

/**
 * Same directory Tauri's `app_data_dir()` resolves for the bundle identifier
 * (the `dirs` crate `data_dir()` joined with the identifier).
 */
function appDataDirectory(environment: DatabasePathEnvironment): string {
  const { platform, homeDirectory, variables } = environment;
  if (platform === 'darwin') {
    return join(
      homeDirectory,
      'Library',
      'Application Support',
      APP_IDENTIFIER
    );
  }
  if (platform === 'win32') {
    const roaming =
      nonEmpty(variables.APPDATA) ?? join(homeDirectory, 'AppData', 'Roaming');
    return join(roaming, APP_IDENTIFIER);
  }
  // `dirs` only honours XDG_DATA_HOME when it is an absolute path.
  const xdgDataHome = nonEmpty(variables.XDG_DATA_HOME);
  const dataHome =
    xdgDataHome !== undefined && isAbsolute(xdgDataHome)
      ? xdgDataHome
      : join(homeDirectory, '.local', 'share');
  return join(dataHome, APP_IDENTIFIER);
}

/** `NOTACION_DB_PATH` when set, otherwise the app's own database file. */
export function resolveDatabasePath(
  environment: DatabasePathEnvironment = currentEnvironment()
): string {
  const override = nonEmpty(environment.variables[DATABASE_PATH_ENV]);
  if (override !== undefined) {
    return override;
  }
  return join(appDataDirectory(environment), DATABASE_FILE_NAME);
}
