import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { resolveDatabasePath } from '../src/db/database-path';

const IDENTIFIER = 'com.alfonsochavarro.notacion';

describe('resolveDatabasePath', () => {
  test('AUTUMN_DB_PATH wins on every platform', () => {
    expect(
      resolveDatabasePath({
        platform: 'darwin',
        homeDirectory: '/Users/me',
        variables: { AUTUMN_DB_PATH: '/tmp/custom.db' }
      })
    ).toBe('/tmp/custom.db');
  });

  test('macOS uses Application Support/<identifier>', () => {
    expect(
      resolveDatabasePath({
        platform: 'darwin',
        homeDirectory: '/Users/me',
        variables: {}
      })
    ).toBe(
      join('/Users/me/Library/Application Support', IDENTIFIER, 'autumn.db')
    );
  });

  test('Windows uses %APPDATA%\\<identifier>', () => {
    expect(
      resolveDatabasePath({
        platform: 'win32',
        homeDirectory: 'C:\\Users\\me',
        variables: { APPDATA: 'C:\\Users\\me\\AppData\\Roaming' }
      })
    ).toBe(join('C:\\Users\\me\\AppData\\Roaming', IDENTIFIER, 'autumn.db'));
  });

  test('Linux honours an absolute XDG_DATA_HOME, else ~/.local/share', () => {
    expect(
      resolveDatabasePath({
        platform: 'linux',
        homeDirectory: '/home/me',
        variables: { XDG_DATA_HOME: '/data' }
      })
    ).toBe(join('/data', IDENTIFIER, 'autumn.db'));
    expect(
      resolveDatabasePath({
        platform: 'linux',
        homeDirectory: '/home/me',
        variables: { XDG_DATA_HOME: 'relative' }
      })
    ).toBe(join('/home/me/.local/share', IDENTIFIER, 'autumn.db'));
  });
});
