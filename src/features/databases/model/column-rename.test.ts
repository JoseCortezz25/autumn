import { describe, expect, it } from 'vitest';
import {
  MAX_COLUMN_NAME_CHARS,
  duplicateColumnName,
  resolveColumnRename,
  resolveNewColumnName
} from './column-rename';

describe('resolveColumnRename', () => {
  it('returns the trimmed name when it changed', () => {
    expect(resolveColumnRename('  Due date ', 'Date')).toBe('Due date');
  });

  it('ignores empty drafts and unchanged names', () => {
    expect(resolveColumnRename('   ', 'Date')).toBeNull();
    expect(resolveColumnRename(' Date ', 'Date')).toBeNull();
  });
});

describe('resolveNewColumnName', () => {
  it('uses the typed name, or the type label when it is empty', () => {
    expect(resolveNewColumnName('  Owner ', 'Text')).toBe('Owner');
    expect(resolveNewColumnName('   ', 'Email')).toBe('Email');
  });
});

describe('duplicateColumnName', () => {
  it('appends the suffix', () => {
    expect(duplicateColumnName('Status', ' copy')).toBe('Status copy');
  });

  it('cuts a long name so the copy still fits the limit', () => {
    const name = 'n'.repeat(MAX_COLUMN_NAME_CHARS);
    const copy = duplicateColumnName(name, ' copy');
    expect([...copy]).toHaveLength(MAX_COLUMN_NAME_CHARS);
    expect(copy.endsWith(' copy')).toBe(true);
  });
});
