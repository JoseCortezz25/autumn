import { describe, expect, it } from 'vitest';
import {
  toJsonString,
  toShellArgument,
  toTomlKey,
  toTomlString
} from './config-quoting';

describe('toJsonString', () => {
  it('escapes Windows backslashes and quotes', () => {
    expect(toJsonString('C:\\Program Files\\notacion\\notacion-mcp.exe')).toBe(
      '"C:\\\\Program Files\\\\notacion\\\\notacion-mcp.exe"'
    );
    expect(toJsonString('/tmp/say "hi"')).toBe('"/tmp/say \\"hi\\""');
  });
});

describe('toTomlString', () => {
  it('produces a TOML basic string', () => {
    expect(
      toTomlString('/Applications/notacion.app/Contents/MacOS/notacion-mcp')
    ).toBe('"/Applications/notacion.app/Contents/MacOS/notacion-mcp"');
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
    expect(toTomlKey('notacion')).toBe('notacion');
    expect(toTomlKey('my notes')).toBe('"my notes"');
  });
});

describe('toShellArgument', () => {
  it('single-quotes POSIX paths so spaces and $ are literal', () => {
    expect(
      toShellArgument('/Users/ana/My Apps/$HOME/notacion-mcp', false)
    ).toBe("'/Users/ana/My Apps/$HOME/notacion-mcp'");
  });

  it('closes and reopens the quotes around a single quote', () => {
    expect(toShellArgument("/Users/o'neil/notacion-mcp", false)).toBe(
      "'/Users/o'\\''neil/notacion-mcp'"
    );
  });

  it('double-quotes Windows paths and keeps backslashes', () => {
    expect(
      toShellArgument('C:\\Program Files\\notacion\\notacion-mcp.exe', true)
    ).toBe('"C:\\Program Files\\notacion\\notacion-mcp.exe"');
  });
});
