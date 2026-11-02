import { describe, expect, it } from 'vitest';
import { resolveColumnRename } from './column-rename';

describe('resolveColumnRename', () => {
  it('returns the trimmed name when it changed', () => {
    expect(resolveColumnRename('  Due date ', 'Date')).toBe('Due date');
  });

  it('ignores empty drafts and unchanged names', () => {
    expect(resolveColumnRename('   ', 'Date')).toBeNull();
    expect(resolveColumnRename(' Date ', 'Date')).toBeNull();
  });
});
