/**
 * Unsaved meeting notes, kept per meeting id for the session (outside React)
 * so no typed text is lost silently. Only what a draft needs is kept: its
 * text, the revision it was typed over and its issue. Stored notes are never
 * mirrored here: a meeting's entry goes away once its draft is saved or
 * dropped.
 *
 * - An edit starts a draft based on the revision it was typed over
 *   (`baseVersion`) and is saved after `delayMs` (debounced).
 * - Saves of one meeting run one at a time. Text typed while a save is in
 *   flight stays a draft, rebased on the saved revision, and is saved next.
 * - What a save stored goes to the `onSaved` handlers of that meeting (each
 *   mounted block applies it to the meeting it shows).
 * - A `conflict` keeps the draft (no more saves) until `reload` drops it; a
 *   draft too long to save, or a failed save, is kept and retried on the next
 *   edit or flush (`flushAll` runs when the window closes or hides). A draft
 *   whose meeting no longer exists (`not_found`) is dropped.
 * - A draft outlives its block: when the block mounts again (note switch,
 *   scroll, the other pane) it shows the draft and its issue.
 * - A block that mounts while a save of its meeting is in flight waits for
 *   it (`saving`) before reading the meeting, so it never shows the notes
 *   that save replaced.
 */

export const MEETING_NOTES_ISSUES = {
  /** The stored notes changed elsewhere since this draft was started. */
  conflict: 'conflict',
  tooLong: 'tooLong',
  saveFailed: 'saveFailed'
} as const;

export type MeetingNotesIssue =
  (typeof MEETING_NOTES_ISSUES)[keyof typeof MEETING_NOTES_ISSUES];

/** Immutable: a new object on every change (a `useSyncExternalStore` snapshot). */
export interface MeetingNotesDraft {
  text: string;
  /** The stored `notesVersion` the draft was typed over. */
  baseVersion: number;
  issue: MeetingNotesIssue | null;
}

/** What a save returns: at least the revision it stored. */
export interface SavedMeetingNotes {
  notesVersion: number;
}

export type SaveMeetingNotes<TSaved extends SavedMeetingNotes> = (
  meetingId: string,
  notes: string,
  expectedNotesVersion: number
) => Promise<TSaved>;

export interface MeetingNotesDraftsOptions<TSaved extends SavedMeetingNotes> {
  save: SaveMeetingNotes<TSaved>;
  /** Whether a save error is a `conflict`. */
  isConflict: (error: unknown) => boolean;
  /** Whether a save error means the meeting no longer exists (`not_found`). */
  isGone: (error: unknown) => boolean;
  maxBytes: number;
  delayMs: number;
}

export interface MeetingNotesDrafts<TSaved extends SavedMeetingNotes> {
  /** The unsaved draft of a meeting, if any. */
  draft: (meetingId: string) => MeetingNotesDraft | undefined;
  subscribe: (meetingId: string, listener: () => void) => () => void;
  /** `handler` receives what each save of this meeting stored. */
  onSaved: (meetingId: string, handler: (saved: TSaved) => void) => () => void;
  /** `storedVersion`: the revision shown when the edit started. */
  edit: (meetingId: string, text: string, storedVersion: number) => void;
  /** Saves now; resolves once nothing more can be saved (or a save failed). */
  flush: (meetingId: string) => Promise<void>;
  /** The save of this meeting in flight, if any (it never rejects). */
  saving: (meetingId: string) => Promise<void> | undefined;
  /** Flushes every meeting with a draft (window close or hide). */
  flushAll: () => Promise<void>;
  /** Drops the draft (after a conflict): the stored notes show again. */
  reload: (meetingId: string) => void;
  /** How many meetings have a draft (tests: nothing else is retained). */
  size: () => number;
}

/** Rounds a flush may run: a save, then the text typed during it. */
const MAX_FLUSH_ROUNDS = 4;

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function createMeetingNotesDrafts<TSaved extends SavedMeetingNotes>(
  options: MeetingNotesDraftsOptions<TSaved>
): MeetingNotesDrafts<TSaved> {
  const drafts = new Map<string, MeetingNotesDraft>();
  const listeners = new Map<string, Set<() => void>>();
  const savedHandlers = new Map<string, Set<(saved: TSaved) => void>>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const inFlight = new Map<string, Promise<void>>();

  function addTo<T>(
    sets: Map<string, Set<T>>,
    meetingId: string,
    item: T
  ): () => void {
    const set = sets.get(meetingId) ?? new Set<T>();
    set.add(item);
    sets.set(meetingId, set);
    return () => {
      set.delete(item);
      if (set.size === 0 && sets.get(meetingId) === set) {
        sets.delete(meetingId);
      }
    };
  }

  function setDraft(meetingId: string, draft: MeetingNotesDraft | null): void {
    if (draft === null) {
      drafts.delete(meetingId);
    } else {
      drafts.set(meetingId, draft);
    }
    for (const listener of listeners.get(meetingId) ?? []) {
      listener();
    }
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
    const draft = drafts.get(meetingId);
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
          // The blocks show the stored notes before the draft goes away.
          for (const handler of savedHandlers.get(meetingId) ?? []) {
            handler(saved);
          }
          const current = drafts.get(meetingId);
          if (current && current.text !== text) {
            // Typed while saving: keep it, over the revision just saved.
            setDraft(meetingId, {
              ...current,
              baseVersion: saved.notesVersion,
              issue: null
            });
            schedule(meetingId);
          } else {
            setDraft(meetingId, null);
          }
        },
        (error: unknown) => {
          if (options.isGone(error)) {
            // Nothing left to save it to: never retried.
            clearTimer(meetingId);
            setDraft(meetingId, null);
            return;
          }
          const current = drafts.get(meetingId);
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
      const draft = drafts.get(meetingId);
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
    draft: meetingId => drafts.get(meetingId),
    subscribe: (meetingId, listener) => addTo(listeners, meetingId, listener),
    onSaved: (meetingId, handler) => addTo(savedHandlers, meetingId, handler),
    edit(meetingId, text, storedVersion) {
      const draft = drafts.get(meetingId);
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
    saving: meetingId => inFlight.get(meetingId),
    async flushAll() {
      const ids = new Set([...drafts.keys(), ...inFlight.keys()]);
      await Promise.all([...ids].map(flush));
    },
    reload(meetingId) {
      clearTimer(meetingId);
      setDraft(meetingId, null);
    },
    size: () => drafts.size
  };
}
