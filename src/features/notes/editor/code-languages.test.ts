import { describe, expect, it } from 'vitest';
import { codeInfoWord, resolveCodeLanguage } from './code-languages';

describe('resolveCodeLanguage', () => {
  it('resolves common names, aliases and extensions', () => {
    const names = Object.fromEntries(
      [
        'ts',
        'js',
        'sh',
        'bash',
        'rs',
        'py',
        'yml',
        'json',
        'html',
        'css',
        'sql',
        'md',
        'golang',
        'TypeScript'
      ].map(info => [info, resolveCodeLanguage(info)?.name ?? null])
    );
    expect(names).toEqual({
      ts: 'TypeScript',
      js: 'JavaScript',
      sh: 'Shell',
      bash: 'Shell',
      rs: 'Rust',
      py: 'Python',
      yml: 'YAML',
      json: 'JSON',
      html: 'HTML',
      css: 'CSS',
      sql: 'SQL',
      md: 'Markdown',
      golang: 'Go',
      TypeScript: 'TypeScript'
    });
  });

  it('uses the first word of the info string', () => {
    expect(resolveCodeLanguage('  rust title="main.rs"')?.name).toBe('Rust');
  });

  it('returns null for unknown or missing languages', () => {
    expect(resolveCodeLanguage('')).toBeNull();
    expect(resolveCodeLanguage('not-a-language')).toBeNull();
  });
});

describe('codeInfoWord', () => {
  it('returns the lowercased first word of the info string', () => {
    expect(codeInfoWord('  TypeScript  title="a.ts"')).toBe('typescript');
    expect(codeInfoWord('')).toBe('');
    expect(codeInfoWord('   ')).toBe('');
  });
});
