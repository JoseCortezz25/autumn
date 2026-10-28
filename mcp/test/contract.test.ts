import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { ERROR_CODE } from '../src/shared/app-error';
import * as contract from '../src/shared/contract';
import { migrationFiles } from './test-database';

const REPOSITORY_ROOT = resolve(import.meta.dir, '../..');

/** The Rust core asserts the same file against its constants (`contract_tests.rs`). */
const contractJsonSchema = z.object({
  database: z.object({
    appIdentifier: z.string(),
    fileName: z.string(),
    schemaVersion: z.number(),
    busyTimeoutMs: z.number()
  }),
  note: z.object({
    maxTitleChars: z.number(),
    maxContentBytes: z.number(),
    defaultTitle: z.string()
  }),
  search: z.object({ maxQueryChars: z.number(), maxResults: z.number() }),
  group: z.object({ maxNameChars: z.number(), maxGroups: z.number() }),
  errorCodes: z.array(z.string()),
  links: z.object({
    maxLinksPerNote: z.number(),
    maxTargetChars: z.number(),
    snippetCharsBefore: z.number(),
    snippetCharsAfter: z.number()
  })
});

const sharedContract = contractJsonSchema.parse(
  JSON.parse(
    readFileSync(
      resolve(REPOSITORY_ROOT, 'docs/contracts/notes-contract.json'),
      'utf8'
    )
  )
);

describe('shared notes contract', () => {
  test('MCP limits match docs/contracts/notes-contract.json', () => {
    expect({
      database: {
        appIdentifier: contract.APP_IDENTIFIER,
        fileName: contract.DATABASE_FILE_NAME,
        schemaVersion: contract.SCHEMA_VERSION,
        busyTimeoutMs: contract.BUSY_TIMEOUT_MS
      },
      note: {
        maxTitleChars: contract.MAX_NOTE_TITLE_CHARS,
        maxContentBytes: contract.MAX_NOTE_CONTENT_BYTES,
        defaultTitle: contract.DEFAULT_NOTE_TITLE
      },
      search: {
        maxQueryChars: contract.MAX_SEARCH_QUERY_CHARS,
        maxResults: contract.MAX_SEARCH_RESULTS
      },
      group: {
        maxNameChars: contract.MAX_GROUP_NAME_CHARS,
        maxGroups: contract.MAX_GROUPS
      }
    }).toEqual({
      database: sharedContract.database,
      note: sharedContract.note,
      search: sharedContract.search,
      group: sharedContract.group
    });
  });

  test('link limits match the contract', () => {
    expect({
      maxLinksPerNote: contract.MAX_LINKS_PER_NOTE,
      maxTargetChars: contract.MAX_LINK_TARGET_CHARS,
      snippetCharsBefore: contract.SNIPPET_CHARS_BEFORE,
      snippetCharsAfter: contract.SNIPPET_CHARS_AFTER
    }).toEqual(sharedContract.links);
  });

  test('error codes match the contract', () => {
    const codes: string[] = Object.values(ERROR_CODE);
    expect(codes.sort()).toEqual([...sharedContract.errorCodes].sort());
  });

  test('schema version equals the number of Rust migrations', () => {
    expect(migrationFiles().length).toBe(contract.SCHEMA_VERSION);
  });

  test('app identifier matches tauri.conf.json', () => {
    const tauriConfig = z
      .object({ identifier: z.string() })
      .parse(
        JSON.parse(
          readFileSync(
            resolve(REPOSITORY_ROOT, 'src-tauri/tauri.conf.json'),
            'utf8'
          )
        )
      );
    expect(tauriConfig.identifier).toBe(contract.APP_IDENTIFIER);
  });
});
