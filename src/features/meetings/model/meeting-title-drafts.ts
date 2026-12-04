/**
 * Meeting renames, kept per meeting id for the session (outside React) so a
 * typed title is never lost silently:
 *
 * - Renames of one meeting run one at a time, in order. Committing the title
 *   already queued reuses that rename (the window close flush and a block
 *   may both commit it).
 * - A newer title always wins: committing one drops a kept failed title, and
 *   a failed rename is kept only when no newer one was queued after it.
 * - A title whose rename failed is kept until a newer title is committed or
 *   it is dropped; a block that mounts again shows it with its failure. A
 *   title whose meeting no longer exists (`not_found`) is never kept.
 * - `flushAll` (window close or hide) waits for renames in flight and retries
 *   the kept titles, so a rename started by a blur, or one that failed after
 *   its block went away, is not lost.
 */

export type RenameMeeting<TSaved> = (
  meetingId: string,
  title: string
) => Promise<TSaved>;

export interface MeetingTitleDrafts<TSaved> {
  /** The title whose rename failed, if any. */
  failed: (meetingId: string) => string | undefined;
  /** Renames to `title`: the saved meeting, or `null` when it failed (then kept). */
  commit: (meetingId: string, title: string) => Promise<TSaved | null>;
  /** Forgets a kept title (the field went back to the stored title). */
  drop: (meetingId: string) => void;
  /** Waits for every rename in flight and retries every kept title. */
  flushAll: () => Promise<void>;
  /** How many meetings have a rename queued or a kept title (tests). */
  size: () => number;
}

interface QueuedRename<TSaved> {
  title: string;
  run: Promise<TSaved | null>;
}

/**
 * `isGone`: whether a rename error means the meeting no longer exists
 * (`not_found`).
 */
export function createMeetingTitleDrafts<TSaved>(
  rename: RenameMeeting<TSaved>,
  isGone: (error: unknown) => boolean
): MeetingTitleDrafts<TSaved> {
  const failed = new Map<string, string>();
  const queued = new Map<string, QueuedRename<TSaved>>();

  function commit(meetingId: string, title: string): Promise<TSaved | null> {
    const last = queued.get(meetingId);
    if (last?.title === title) {
      return last.run;
    }
    const previous = last?.run ?? Promise.resolve(null);
    failed.delete(meetingId);
    const isNewest = () => queued.get(meetingId)?.run === run;
    const run: Promise<TSaved | null> = previous
      .then(() => rename(meetingId, title))
      .then(
        saved => saved,
        (error: unknown) => {
          if (isNewest() && !isGone(error)) {
            failed.set(meetingId, title);
          }
          return null;
        }
      )
      .finally(() => {
        if (isNewest()) {
          queued.delete(meetingId);
        }
      });
    queued.set(meetingId, { title, run });
    return run;
  }

  return {
    failed: meetingId => failed.get(meetingId),
    commit,
    drop(meetingId) {
      failed.delete(meetingId);
    },
    async flushAll() {
      await Promise.all([...queued.values()].map(entry => entry.run));
      await Promise.all(
        [...failed].map(([meetingId, title]) => commit(meetingId, title))
      );
    },
    size: () => new Set([...failed.keys(), ...queued.keys()]).size
  };
}
