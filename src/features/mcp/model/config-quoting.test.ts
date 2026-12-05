import { describe, expect, it } from 'vitest';
import {
  toJsonString,
  toShellArgument,
  toTomlKey,
  toTomlString
} from './config-quoting';

describe('toJsonString', () => {
  it('escapes Windows backslashes and quotes', () => {
    expect(toJsonString('C:\\Program Files\\autumn\\autumn-mcp.exe')).toBe(
      '"C:\\\\Program Files\\\\autumn\\\\autumn-mcp.exe"'
    );
    expect(toJsonString('/tmp/say "hi"')).toBe('"/tmp/say \\"hi\\""');
  });
});

describe('toTomlString', () => {
  it('produces a TOML basic string', () => {
    expect(
      toTomlString('/Applications/autumn.app/Contents/MacOS/autumn-mcp')
    ).toBe('"/Applications/autumn.app/Contents/MacOS/autumn-mcp"');
  });

  it('escapes backslashes, quotes and control characters', () => {
    expect(toTomlString('C:\\Users\\Ana "A"\\bin')).toBe(
      '"C:\\\\Users\\\\Ana \\"A\\"\\\\bin"'
    );
    expect(toTomlString('a\tb\nc\u0001')).toBe('"a\\tb\\nc\\u0001"');
  });
});

describe('toTomlKey', () => {
  it('keeps bare keys and quotes the rest', () => {
    expect(toTomlKey('autumn')).toBe('autumn');
    expect(toTomlKey('my notes')).toBe('"my notes"');
  });
});

describe('toShellArgument', () => {
  it('single-quotes POSIX paths so spaces and $ are literal', () => {
    expect(toShellArgument('/Users/ana/My Apps/$HOME/autumn-mcp', false)).toBe(
      "'/Users/ana/My Apps/$HOME/autumn-mcp'"
    );
  });

  it('closes and reopens the quotes around a single quote', () => {
    expect(toShellArgument("/Users/o'neil/autumn-mcp", false)).toBe(
      "'/Users/o'\\''neil/autumn-mcp'"
    );
  });

  it('double-quotes Windows paths and keeps backslashes', () => {
    expect(
      toShellArgument('C:\\Program Files\\autumn\\autumn-mcp.exe', true)
    ).toBe('"C:\\Program Files\\autumn\\autumn-mcp.exe"');
  });
});
