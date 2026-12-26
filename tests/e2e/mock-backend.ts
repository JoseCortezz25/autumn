import { randomUUID } from 'node:crypto';
import type { CallDetectionSettingDto } from '@/features/call-detection/api/call-detection.contracts';
import type { DatabaseSummaryDto } from '@/features/databases/api/database.contracts';
import type { GroupDto } from '@/features/groups/api/group.contracts';
import type { MeetingDto } from '@/features/meetings/api/meeting.contracts';
import type {
  BacklinkDto,
  CreateNoteRequest,
  NoteDto,
  NoteSummaryDto,
  NoteTitleDto,
  ResolveNoteLinkResponse,
  UpdateNoteRequest
} from '@/features/notes/api/note.contracts';
import type {
  GetNoteStatsRequest,
  NoteStatsDto
} from '@/features/stats/api/stats.contracts';
import type {
  EditorModeDto,
  ThemeDto,
  TransparencyDto,
  VimModeDto
} from '@/features/theme/api/theme.contracts';
import { ERROR_CODES } from '@/shared/ipc/contracts';
import type { AppErrorDto, ErrorCode } from '@/shared/ipc/contracts';
import type { SeedData, StoredNote } from './seed-data';

const DEFAULT_TITLE = 'Untitled';
const MAX_TITLE_CHARS = 200;
const WIKILINK = /\[\[([^\]|\n]+)(?:\|[^\]\n]*)?\]\]/g;
const DAY_LENGTH = 'YYYY-MM-DD'.length;

export interface BackendSettings {
  theme: ThemeDto;
  editorMode: EditorModeDto;
  vimMode: VimModeDto;
  transparency: TransparencyDto;
  callDetection: CallDetectionSettingDto;
}

/** Same values the Rust core returns for an empty `settings` table. */
export const DEFAULT_SETTINGS: BackendSettings = {
  theme: { theme: 'system' },
  editorMode: { editorMode: 'toggle' },
  vimMode: { enabled: false },
  transparency: { enabled: true, intensity: 'subtle' },
  callDetection: { isEnabled: true }
};

/** A command that fails like a Rust one: rejects with an `AppErrorDto`. */
export class CommandFailure extends Error {
  readonly dto: AppErrorDto;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'CommandFailure';
    this.dto = { code, message, retryable: false, requestId: randomUUID() };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The `request` argument of a command. Like the Rust DTOs
 * (`deny_unknown_fields`), a missing or unknown field is an error, so a client
 * that drifts from the contract fails here too.
 */
function readRequest<TRequest>(
  args: unknown,
  required: ReadonlyArray<keyof TRequest & string>,
  optional: ReadonlyArray<keyof TRequest & string> = []
): TRequest {
  const request = isRecord(args) ? args.request : undefined;
  if (!isRecord(request)) {
    throw new Error('invalid args: the command needs a `request` object');
  }
  const missing = required.filter(key => request[key] === undefined);
  const known: ReadonlyArray<string> = [...required, ...optional];
  const unknown = Object.keys(request).filter(key => !known.includes(key));
  if (missing.length > 0 || unknown.length > 0) {
    throw new Error(
      `invalid args: missing [${missing.join(', ')}], unknown [${unknown.join(', ')}]`
    );
  }
  return request as TRequest;
}

function toNoteDto({ position: _position, ...note }: StoredNote): NoteDto {
  return note;
}

function toSummary({ content: _content, ...note }: StoredNote): NoteSummaryDto {
  return note;
}

/** `updated_at DESC, id ASC`, the order of every SQLite list query. */
function byRecency(a: StoredNote, b: StoredNote): number {
  return b.updatedAt - a.updatedAt || a.id.localeCompare(b.id);
}

function byCreation(a: StoredNote, b: StoredNote): number {
  return a.createdAt - b.createdAt || a.id.localeCompare(b.id);
}

function titleKey(title: string): string {
  return title.trim().toLowerCase();
}

function linkTargets(content: string): string[] {
  return Array.from(content.matchAll(WIKILINK), match => titleKey(match[1]));
}

function parseTitle(raw: string): string {
  const title = raw.trim();
  if (title === '' || title.length > MAX_TITLE_CHARS) {
    throw new CommandFailure(
      ERROR_CODES.validationFailed,
      'The note title is not valid.'
    );
  }
  return title;
}

type CommandHandler = (args: unknown) => unknown;

/**
 * In-memory stand-in for the Rust core, reduced to what the E2E flows use.
 * It lives in the test process, so its data survives `page.reload()` the way
 * SQLite does.
 */
export class MockBackend {
  private readonly notes: StoredNote[];
  private readonly groups: GroupDto[];
  private readonly settings: BackendSettings;
  private readonly handlers: ReadonlyMap<string, CommandHandler>;

  constructor(seed: SeedData, settings: Partial<BackendSettings> = {}) {
    this.notes = seed.notes;
    this.groups = seed.groups;
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
    this.handlers = new Map<string, CommandHandler>([
      ['list_notes', () => this.listNotes()],
      ['search_notes', args => this.searchNotes(args)],
      ['get_note', args => this.getNote(args)],
      ['create_note', args => this.createNote(args)],
      ['update_note', args => this.updateNote(args)],
      ['delete_note', args => this.deleteNote(args)],
      ['set_note_icon', args => this.setNoteIcon(args)],
      ['list_note_titles', () => this.listNoteTitles()],
      ['resolve_note_link', args => this.resolveNoteLink(args)],
      ['get_backlinks', args => this.getBacklinks(args)],
      ['get_note_stats', args => this.getNoteStats(args)],
      ['list_groups', () => this.groups],
      ['list_databases', (): DatabaseSummaryDto[] => []],
      ['list_meetings_for_note', (): MeetingDto[] => []],
      ['get_theme', () => this.settings.theme],
      ['set_theme', args => this.setTheme(args)],
      ['get_editor_mode', () => this.settings.editorMode],
      ['set_editor_mode', args => this.setEditorMode(args)],
      ['get_vim_mode', () => this.settings.vimMode],
      ['set_vim_mode', args => this.setVimMode(args)],
      ['get_transparency', () => this.settings.transparency],
      ['set_transparency', args => this.setTransparency(args)],
      ['get_call_detection', () => this.settings.callDetection],
      ['set_call_detection', args => this.setCallDetection(args)]
    ]);
  }

  has(command: string): boolean {
    return this.handlers.has(command);
  }

  run(command: string, args: unknown): unknown {
    const handler = this.handlers.get(command);
    if (!handler) {
      throw new Error(`The E2E mock has no handler for ${command}`);
    }
    return handler(args);
  }

  /** What "SQLite" holds now, for assertions about persisted data. */
  findNoteByTitle(title: string): NoteDto | undefined {
    const note = this.notes.find(candidate => candidate.title === title);
    return note && toNoteDto(note);
  }

  readSettings(): BackendSettings {
    return this.settings;
  }

  private findNote(noteId: string): StoredNote {
    const note = this.notes.find(candidate => candidate.id === noteId);
    if (!note) {
      throw new CommandFailure(
        ERROR_CODES.notFound,
        'The note does not exist.'
      );
    }
    return note;
  }

  private listNotes(): NoteSummaryDto[] {
    return [...this.notes].sort(byRecency).map(toSummary);
  }

  private searchNotes(args: unknown): NoteSummaryDto[] {
    const request = readRequest<{ query: string }>(args, ['query']);
    const query = request.query.trim().toLowerCase();
    return this.notes
      .filter(note =>
        `${note.title}\n${note.content}`.toLowerCase().includes(query)
      )
      .sort(byRecency)
      .map(toSummary);
  }

  private getNote(args: unknown): NoteDto {
    const { noteId } = readRequest<{ noteId: string }>(args, ['noteId']);
    return toNoteDto(this.findNote(noteId));
  }

  private createNote(args: unknown): NoteDto {
    const request = readRequest<CreateNoteRequest>(
      args,
      [],
      [
        'title',
        'content',
        'groupId',
        'parentId',
        'pageMarker',
        'icon',
        'iconColor'
      ]
    );
    const groupId = request.groupId ?? null;
    if (groupId && !this.groups.some(group => group.id === groupId)) {
      throw new CommandFailure(
        ERROR_CODES.notFound,
        'The group does not exist.'
      );
    }
    const now = Date.now();
    const siblings = this.notes.filter(note => note.groupId === groupId);
    const note: StoredNote = {
      id: randomUUID(),
      title: request.title?.trim() ? parseTitle(request.title) : DEFAULT_TITLE,
      content: request.content ?? '',
      groupId,
      parentId: request.parentId ?? null,
      databaseId: null,
      pinnedAt: null,
      icon: request.icon === undefined ? 'sparkle' : request.icon,
      iconColor:
        request.iconColor === undefined
          ? request.icon === undefined
            ? 'blue'
            : null
          : request.iconColor,
      version: 1,
      createdAt: now,
      updatedAt: now,
      // New notes are listed first in their group (contract §3.1).
      position:
        siblings.length === 0
          ? 0
          : Math.min(...siblings.map(sibling => sibling.position)) - 1
    };
    this.notes.push(note);
    return toNoteDto(note);
  }

  private updateNote(args: unknown): NoteDto {
    const request = readRequest<UpdateNoteRequest>(args, [
      'noteId',
      'title',
      'content',
      'expectedVersion'
    ]);
    const note = this.findNote(request.noteId);
    const title = parseTitle(request.title);
    if (note.version !== request.expectedVersion) {
      throw new CommandFailure(
        ERROR_CODES.conflict,
        'The note was changed elsewhere.'
      );
    }
    Object.assign(note, {
      title,
      content: request.content,
      version: note.version + 1,
      updatedAt: Date.now()
    });
    return toNoteDto(note);
  }

  private deleteNote(args: unknown): void {
    const { noteId } = readRequest<{ noteId: string }>(args, ['noteId']);
    this.notes.splice(this.notes.indexOf(this.findNote(noteId)), 1);
  }

  private setNoteIcon(args: unknown): NoteDto {
    const request = readRequest<{
      noteId: string;
      icon: string | null;
      iconColor: string | null;
    }>(args, ['noteId', 'icon', 'iconColor']);
    const note = this.findNote(request.noteId);
    note.icon = request.icon;
    note.iconColor = request.iconColor;
    return toNoteDto(note);
  }

  private listNoteTitles(): NoteTitleDto[] {
    return [...this.notes]
      .sort(byCreation)
      .map(({ id, title, createdAt, icon, iconColor }) => ({
        id,
        title,
        createdAt,
        icon,
        iconColor
      }));
  }

  private resolveNoteLink(args: unknown): ResolveNoteLinkResponse {
    const request = readRequest<{ title: string }>(args, ['title']);
    const key = titleKey(request.title);
    const target = [...this.notes]
      .sort(byCreation)
      .find(note => titleKey(note.title) === key);
    return { noteId: target?.id ?? null };
  }

  private getBacklinks(args: unknown): BacklinkDto[] {
    const { noteId } = readRequest<{ noteId: string }>(args, ['noteId']);
    const key = titleKey(this.findNote(noteId).title);
    return this.notes
      .filter(note => note.id !== noteId)
      .sort(byRecency)
      .flatMap(note => {
        const linkCount = linkTargets(note.content).filter(
          target => target === key
        ).length;
        const snippet =
          note.content
            .split('\n')
            .find(line => linkTargets(line).includes(key)) ?? '';
        return linkCount > 0
          ? [{ note: toSummary(note), snippet, linkCount }]
          : [];
      });
  }

  private getNoteStats(args: unknown): NoteStatsDto {
    const { tzOffsetMinutes } = readRequest<GetNoteStatsRequest>(args, [
      'tzOffsetMinutes'
    ]);
    const counts = new Map<string, number>();
    for (const note of this.notes) {
      const day = new Date(note.createdAt + tzOffsetMinutes * 60_000)
        .toISOString()
        .slice(0, DAY_LENGTH);
      counts.set(day, (counts.get(day) ?? 0) + 1);
    }
    return {
      totalNotes: this.notes.length,
      totalGroups: this.groups.length,
      totalLinks: this.notes.reduce(
        (total, note) => total + new Set(linkTargets(note.content)).size,
        0
      ),
      dailyCounts: Array.from(counts, ([day, count]) => ({ day, count })).sort(
        (a, b) => a.day.localeCompare(b.day)
      )
    };
  }

  private setTheme(args: unknown): ThemeDto {
    this.settings.theme = { ...readRequest<ThemeDto>(args, ['theme']) };
    return this.settings.theme;
  }

  private setEditorMode(args: unknown): EditorModeDto {
    this.settings.editorMode = {
      ...readRequest<EditorModeDto>(args, ['editorMode'])
    };
    return this.settings.editorMode;
  }

  private setVimMode(args: unknown): VimModeDto {
    this.settings.vimMode = { ...readRequest<VimModeDto>(args, ['enabled']) };
    return this.settings.vimMode;
  }

  private setTransparency(args: unknown): TransparencyDto {
    this.settings.transparency = {
      ...readRequest<TransparencyDto>(args, ['enabled', 'intensity'])
    };
    return this.settings.transparency;
  }

  private setCallDetection(args: unknown): CallDetectionSettingDto {
    this.settings.callDetection = {
      ...readRequest<CallDetectionSettingDto>(args, ['isEnabled'])
    };
    return this.settings.callDetection;
  }
}
