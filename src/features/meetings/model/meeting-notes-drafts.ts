/**
 * Unsaved meeting notes, kept per meeting id for the whole session (outside
 * React), so no typed text is lost silently:
 *
 * - An edit starts a draft based on the revision it was typed over
 *   (`baseVersion`) and is saved after `delayMs` (debounced).
 * - Saves of one meeting run one at a time. Text typed while a save is in
 *   flight stays a draft, rebased on the saved revision, and is saved next.
 * - A `conflict` keeps the draft (no more saves) until `reload` drops it; a
 *   draft too long to save, or a failed save, is kept and retried on the next
 *   edit or flush.
 * - A draft outlives its block: when the block mounts again (note switch,
 *   scroll, the other pane) it shows the draft and its issue.
 */

export const MEETING_NOTES_ISSUES = {
  /** The stored notes changed elsewhere since this draft was started. */
  conflict: 'conflict',
  tooLong: 'tooLong',
  saveFailed: 'saveFailed'
} as const;

export type MeetingNotesIssue =
  (typeof MEETING_NOTES_ISSUES)[keyof typeof MEETING_NOTES_ISSUES];

export interface MeetingNotesDraft {
  text: string;
  /** The stored `notesVersion` the draft was typed over. */
  baseVersion: number;
  issue: MeetingNotesIssue | null;
}

/** The notes this session last saved, to outlast an older re-read. */
export interface SavedMeetingNotes {
  notes: string;
  notesVersion: number;
}

/** Immutable: a new object on every change (a `useSyncExternalStore` snapshot). */
export interface MeetingNotesEntry {
  draft: MeetingNotesDraft | null;
  saved: SavedMeetingNotes | null;
}

export type SaveMeetingNotes = (
  meetingId: string,
  notes: string,
  expectedNotesVersion: number
) => Promise<SavedMeetingNotes>;

export interface MeetingNotesDraftsOptions {
  save: SaveMeetingNotes;
  /** Whether a save error is a `conflict`. */
  isConflict: (error: unknown) => boolean;
  maxBytes: number;
  delayMs: number;
}

export interface MeetingNotesDrafts {
  entry: (meetingId: string) => MeetingNotesEntry | undefined;
  subscribe: (meetingId: string, listener: () => void) => () => void;
  /** `storedVersion`: the revision shown when the edit started. */
  edit: (meetingId: string, text: string, storedVersion: number) => void;
  /** Saves now; resolves once nothing more can be saved (or a save failed). */
  flush: (meetingId: string) => Promise<void>;
  flushAll: () => Promise<void>;
  /** Drops the draft (after a conflict): the stored notes show again. */
  reload: (meetingId: string) => void;
}

const EMPTY: MeetingNotesEntry = { draft: null, saved: null };

/** Rounds a flush may run: a save, then the text typed during it. */
const MAX_FLUSH_ROUNDS = 4;

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function createMeetingNotesDrafts(
  options: MeetingNotesDraftsOptions
): MeetingNotesDrafts {
  const entries = new Map<string, MeetingNotesEntry>();
  const listeners = new Map<string, Set<() => void>>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const inFlight = new Map<string, Promise<void>>();

  function entryOf(meetingId: string): MeetingNotesEntry {
    return entries.get(meetingId) ?? EMPTY;
  }

  function set(meetingId: string, next: MeetingNotesEntry): void {
    if (next.draft === null && next.saved === null) {
      entries.delete(meetingId);
    } else {
      entries.set(meetingId, next);
    }
    for (const listener of listeners.get(meetingId) ?? []) {
      listener();
    }
  }

  function setDraft(meetingId: string, draft: MeetingNotesDraft | null): void {
    set(meetingId, { ...entryOf(meetingId), draft });
  }

  function clearTimer(meetingId: string): void {
    const timer = timers.get(meetingId);
    if (timer !== undefined) {
      clearTimeout(timer);
      timers.delete(meetingId);
    }
  }

  function schedule(meetingId: string): void {
    clearTimer(meetingId);
    timers.set(
      meetingId,
      setTimeout(() => {
        timers.delete(meetingId);
        void startSave(meetingId);
      }, options.delayMs)
    );
  }

  /** Starts one save of the current draft unless one is running or it is blocked. */
  function startSave(meetingId: string): Promise<void> {
    clearTimer(meetingId);
    const running = inFlight.get(meetingId);
    if (running) {
      return running;
    }
    const draft = entryOf(meetingId).draft;
    if (!draft || draft.issue === MEETING_NOTES_ISSUES.conflict) {
      return Promise.resolve();
    }
    if (byteLength(draft.text) > options.maxBytes) {
      setDraft(meetingId, { ...draft, issue: MEETING_NOTES_ISSUES.tooLong });
      return Promise.resolve();
    }
    const { text, baseVersion } = draft;
    const save = options
      .save(meetingId, text, baseVersion)
      .then(
        saved => {
          const current = entryOf(meetingId).draft;
          const savedNotes = {
            notes: saved.notes,
            notesVersion: saved.notesVersion
          };
          if (current && current.text !== text) {
            // Typed while saving: keep it, over the revision just saved.
            set(meetingId, {
              saved: savedNotes,
              draft: {
                ...current,
                baseVersion: saved.notesVersion,
                issue: null
              }
            });
            schedule(meetingId);
          } else {
            set(meetingId, { saved: savedNotes, draft: null });
          }
        },
        (error: unknown) => {
          const current = entryOf(meetingId).draft;
          if (current) {
            setDraft(meetingId, {
              ...current,
              issue: options.isConflict(error)
                ? MEETING_NOTES_ISSUES.conflict
                : MEETING_NOTES_ISSUES.saveFailed
            });
          }
        }
      )
      .finally(() => {
        inFlight.delete(meetingId);
      });
    inFlight.set(meetingId, save);
    return save;
  }

  async function flush(meetingId: string): Promise<void> {
    for (let round = 0; round < MAX_FLUSH_ROUNDS; round += 1) {
      const running = inFlight.get(meetingId);
      if (running) {
        await running;
        continue;
      }
      const draft = entryOf(meetingId).draft;
      if (
        !draft ||
        draft.issue === MEETING_NOTES_ISSUES.conflict ||
        (round > 0 && draft.issue !== null)
      ) {
        return;
      }
      await startSave(meetingId);
    }
  }

  return {
    entry: meetingId => entries.get(meetingId),
    subscribe(meetingId, listener) {
      const set = listeners.get(meetingId) ?? new Set<() => void>();
      set.add(listener);
      listeners.set(meetingId, set);
      return () => {
        set.delete(listener);
        if (set.size === 0) {
          listeners.delete(meetingId);
        }
      };
    },
    edit(meetingId, text, storedVersion) {
      const draft = entryOf(meetingId).draft;
      const issue =
        draft?.issue === MEETING_NOTES_ISSUES.conflict
          ? MEETING_NOTES_ISSUES.conflict
          : null;
      setDraft(meetingId, {
        text,
        baseVersion: draft ? draft.baseVersion : storedVersion,
        issue
      });
      if (issue === null) {
        schedule(meetingId);
      }
    },
    flush,
    async flushAll() {
      await Promise.all([...entries.keys()].map(flush));
    },
    reload(meetingId) {
      clearTimer(meetingId);
      setDraft(meetingId, null);
    }
  };
}
