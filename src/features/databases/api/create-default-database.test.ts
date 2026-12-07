import { describe, expect, it, vi } from 'vitest';
import { createDatabase } from './database-client';
import { createDefaultDatabase } from './create-default-database';

vi.mock('./database-client', () => ({
  createDatabase: vi.fn(async () => ({ id: 'db' }))
}));

describe('createDefaultDatabase', () => {
  it('creates the Status column with a different color per option', async () => {
    await expect(createDefaultDatabase('host')).resolves.toBe('db');
    const status = vi.mocked(createDatabase).mock.calls[0]?.[0].columns[1];
    expect(status?.options).toEqual(['Not started', 'In progress', 'Done']);
    expect(status?.optionColors).toEqual({
      'Not started': 'gray',
      'In progress': 'orange',
      Done: 'yellow'
    });
  });
});
