import { describe, expect, it } from 'vitest';
import {
  buildDatabaseBlock,
  findDatabaseBlocks,
  isDatabaseId,
  parseDatabaseFence
} from './database-block';

const ID = '3f2b8c1e-9d4a-4b7e-8f10-2a6c5d9e0b11';

describe('isDatabaseId', () => {
  it('accepts UUIDs only', () => {
    expect(isDatabaseId(ID)).toBe(true);
    expect(isDatabaseId('not-a-uuid')).toBe(false);
    expect(isDatabaseId(`${ID}x`)).toBe(false);
  });
});

describe('buildDatabaseBlock', () => {
  it('builds the fenced source that findDatabaseBlocks reads back', () => {
    const source = buildDatabaseBlock(ID);
    expect(source).toBe('```notacion-database\n' + ID + '\n```');
    expect(parseDatabaseFence(source)).toBe(ID);
  });
});

describe('parseDatabaseFence', () => {
  it('rejects anything that is not exactly one database fence', () => {
    expect(parseDatabaseFence('```notacion-database\nnope\n```')).toBeNull();
    expect(parseDatabaseFence(`\`\`\`js\n${ID}\n\`\`\``)).toBeNull();
    expect(
      parseDatabaseFence(`\`\`\`notacion-database\n${ID}\n${ID}\n\`\`\``)
    ).toBeNull();
    expect(parseDatabaseFence(`\`\`\`notacion-database\n${ID}`)).toBeNull();
  });

  it('accepts tilde fences and normalizes the id to lowercase', () => {
    const upper = ID.toUpperCase();
    expect(parseDatabaseFence(`~~~notacion-database\n${upper}\n~~~`)).toBe(ID);
  });
});

describe('findDatabaseBlocks', () => {
  it('returns the id and the source range of each block', () => {
    const block = buildDatabaseBlock(ID);
    const source = `Intro\n\n${block}\n\nAfter`;
    expect(findDatabaseBlocks(source)).toEqual([
      { databaseId: ID, from: 7, to: 7 + block.length }
    ]);
  });

  it('leaves malformed blocks as plain source', () => {
    const source =
      '```notacion-database\nbroken\n```\n\n```notacion-database\n';
    expect(findDatabaseBlocks(source)).toEqual([]);
  });

  it('ignores a database fence nested inside another code fence', () => {
    const source = `\`\`\`\n${buildDatabaseBlock(ID)}\n\`\`\``;
    expect(findDatabaseBlocks(source)).toEqual([]);
  });

  it('finds several blocks in order', () => {
    const other = '0a1b2c3d-0000-4000-8000-000000000001';
    const source = `${buildDatabaseBlock(ID)}\n\n${buildDatabaseBlock(other)}`;
    expect(findDatabaseBlocks(source).map(block => block.databaseId)).toEqual([
      ID,
      other
    ]);
  });
});
