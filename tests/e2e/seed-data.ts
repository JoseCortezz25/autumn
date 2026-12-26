import type { GroupDto } from '@/features/groups/api/group.contracts';
import type { NoteDto } from '@/features/notes/api/note.contracts';

/** A stored note: the full DTO plus the order that only summaries list. */
export interface StoredNote extends NoteDto {
  position: number;
}

export interface SeedData {
  notes: StoredNote[];
  groups: GroupDto[];
}

const MINUTE_MS = 60_000;

export const PROJECT_GROUP = {
  id: '6a1f0c52-5f0e-4b7c-9a52-0c8f4a1f0001',
  name: 'Platform work'
} as const;

export const WELCOME_NOTE = {
  id: '0b9c2f9e-3d1a-4f0b-8c55-5f2f6d1a0001',
  title: 'Release checklist',
  content:
    '# Before the release\n\nCheck both platforms and then read [[Support matrix]].\n\n- Linux packages\n- Windows installer\n'
} as const;

export const MEETING_NOTE = {
  id: '0b9c2f9e-3d1a-4f0b-8c55-5f2f6d1a0002',
  title: 'Weekly planning',
  content: 'Agenda for the quarterly roadmap.\n'
} as const;

const WIDE_TABLE_COLUMNS = [
  'Distribution',
  'Desktop environment',
  'Display server',
  'Webview engine',
  'Package format',
  'Window decorations',
  'Known limitations',
  'Last verified release'
];

function tableRow(cells: ReadonlyArray<string>): string {
  return `| ${cells.join(' | ')} |`;
}

/** Eight columns of at least 160px each: wider than the page at 1180px. */
const WIDE_TABLE = [
  tableRow(WIDE_TABLE_COLUMNS),
  tableRow(WIDE_TABLE_COLUMNS.map(() => '---')),
  tableRow([
    'Ubuntu 22.04',
    'GNOME',
    'Wayland',
    'WebKitGTK 4.1',
    'deb',
    'Drawn by the app',
    'None',
    '0.2.0'
  ]),
  tableRow([
    'Windows 11',
    'Explorer',
    'DWM',
    'WebView2',
    'msi',
    'Native',
    'None',
    '0.2.0'
  ])
].join('\n');

export const WIDE_TABLE_NOTE = {
  id: '0b9c2f9e-3d1a-4f0b-8c55-5f2f6d1a0003',
  title: 'Support matrix',
  content: `Where every build was verified.\n\n${WIDE_TABLE}\n`
} as const;

/** A fresh copy per test: the mock backend changes it in place. */
export function createSeedData(now: number = Date.now()): SeedData {
  const common = {
    version: 1,
    parentId: null,
    databaseId: null,
    pinnedAt: null,
    icon: null,
    iconColor: null
  };
  return {
    groups: [
      {
        ...PROJECT_GROUP,
        position: 0,
        createdAt: now - 90 * MINUTE_MS,
        updatedAt: now - 90 * MINUTE_MS
      }
    ],
    notes: [
      {
        ...common,
        ...WELCOME_NOTE,
        groupId: PROJECT_GROUP.id,
        position: 0,
        createdAt: now - 80 * MINUTE_MS,
        updatedAt: now - 10 * MINUTE_MS
      },
      {
        ...common,
        ...WIDE_TABLE_NOTE,
        groupId: PROJECT_GROUP.id,
        position: 1,
        createdAt: now - 70 * MINUTE_MS,
        updatedAt: now - 20 * MINUTE_MS
      },
      {
        ...common,
        ...MEETING_NOTE,
        groupId: null,
        position: 0,
        createdAt: now - 60 * MINUTE_MS,
        updatedAt: now - 30 * MINUTE_MS
      }
    ]
  };
}
