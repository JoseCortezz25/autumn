import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import {
  COLUMN_TYPES,
  COMPUTED_COLUMN_TYPES,
  SELECT_OPTION_COLORS,
  SORT_DIRECTIONS,
  SORT_KEY_CREATED_AT,
  SORT_KEY_TITLE
} from '../src/features/databases/database-domain';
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
    defaultTitle: z.string(),
    maxIconChars: z.number(),
    iconColors: z.array(z.string()),
    randomIconColors: z.array(z.string()),
    defaultRandomIcons: z.array(z.string())
  }),
  meeting: z.object({
    maxTitleChars: z.number(),
    defaultTitle: z.string(),
    maxNotesBytes: z.number(),
    markerVectorsFile: z.string()
  }),
  search: z.object({ maxQueryChars: z.number(), maxResults: z.number() }),
  group: z.object({ maxNameChars: z.number(), maxGroups: z.number() }),
  errorCodes: z.array(z.string()),
  links: z.object({
    maxLinksPerNote: z.number(),
    maxTargetChars: z.number(),
    snippetCharsBefore: z.number(),
    snippetCharsAfter: z.number()
  }),
  databases: z.object({
    maxNameChars: z.number(),
    maxColumnNameChars: z.number(),
    maxColumns: z.number(),
    maxSelectOptions: z.number(),
    maxSelectOptionChars: z.number(),
    maxTextPropertyChars: z.number(),
    maxPerHost: z.number(),
    columnTypes: z.array(z.string()),
    computedColumnTypes: z.array(z.string()),
    viewSortKeys: z.array(z.string()),
    viewSortDirections: z.array(z.string()),
    selectOptionColors: z.array(z.string())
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
        defaultTitle: contract.DEFAULT_NOTE_TITLE,
        maxIconChars: contract.MAX_NOTE_ICON_CHARS,
        iconColors: [...contract.NOTE_ICON_COLORS] as string[],
        randomIconColors: [...contract.RANDOM_NOTE_ICON_COLORS] as string[],
        defaultRandomIcons: [...contract.DEFAULT_RANDOM_NOTE_ICONS] as string[]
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

  test('meeting limits match the contract', () => {
    expect({
      maxTitleChars: contract.MAX_MEETING_TITLE_CHARS,
      defaultTitle: contract.DEFAULT_MEETING_TITLE,
      maxNotesBytes: contract.MAX_MEETING_NOTES_BYTES,
      markerVectorsFile: 'meeting-marker-vectors.json'
    }).toEqual(sharedContract.meeting);
  });

  test('link limits match the contract', () => {
    expect({
      maxLinksPerNote: contract.MAX_LINKS_PER_NOTE,
      maxTargetChars: contract.MAX_LINK_TARGET_CHARS,
      snippetCharsBefore: contract.SNIPPET_CHARS_BEFORE,
      snippetCharsAfter: contract.SNIPPET_CHARS_AFTER
    }).toEqual(sharedContract.links);
  });

  test('database limits match the contract', () => {
    expect({
      maxNameChars: contract.MAX_DATABASE_NAME_CHARS,
      maxColumnNameChars: contract.MAX_COLUMN_NAME_CHARS,
      maxColumns: contract.MAX_COLUMNS,
      maxSelectOptions: contract.MAX_SELECT_OPTIONS,
      maxSelectOptionChars: contract.MAX_SELECT_OPTION_CHARS,
      maxTextPropertyChars: contract.MAX_TEXT_PROPERTY_CHARS,
      maxPerHost: contract.MAX_DATABASES_PER_HOST,
      columnTypes: [...COLUMN_TYPES].sort() as string[],
      computedColumnTypes: [...COMPUTED_COLUMN_TYPES].sort() as string[],
      viewSortKeys: [SORT_KEY_CREATED_AT, SORT_KEY_TITLE].sort(),
      viewSortDirections: [...SORT_DIRECTIONS].sort() as string[],
      selectOptionColors: [...SELECT_OPTION_COLORS].sort() as string[]
    }).toEqual({
      ...sharedContract.databases,
      columnTypes: [...sharedContract.databases.columnTypes].sort(),
      computedColumnTypes: [
        ...sharedContract.databases.computedColumnTypes
      ].sort(),
      viewSortKeys: [...sharedContract.databases.viewSortKeys].sort(),
      viewSortDirections: [
        ...sharedContract.databases.viewSortDirections
      ].sort(),
      selectOptionColors: [
        ...sharedContract.databases.selectOptionColors
      ].sort()
    });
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
