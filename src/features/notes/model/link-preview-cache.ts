import { previewKeyOf } from './link-chip';

/**
 * The previews (page title, favicon) of link chips, fetched on demand: a
 * chip asks for its URL when it is mounted (it is in the open note), each
 * URL is requested once (concurrent and repeated asks share it), at most a
 * few requests run at a time, and chips subscribe to updates so they
 * change in place when a preview arrives. A failed URL is asked again only
 * after a while (Rust remembers the failure for an hour too).
 */

/** What a chip shows for a fetched page. */
export interface LinkPreview {
  /** The page title; `null`: the chip shows the name derived from its URL. */
  title: string | null;
  /** A loadable favicon URL (`notacion-favicon://…`); `null`: the generic icon. */
  faviconUrl: string | null;
}

export const LINK_PREVIEW_STATUSES = {
  loading: 'loading',
  ready: 'ready',
  failed: 'failed'
} as const;

export type LinkPreviewState =
  | { status: typeof LINK_PREVIEW_STATUSES.loading }
  | { status: typeof LINK_PREVIEW_STATUSES.ready; preview: LinkPreview }
  | { status: typeof LINK_PREVIEW_STATUSES.failed };

/** The previews link chips read (injected into the block editor runtime). */
export interface LinkPreviewSource {
  /** The state of `url`'s preview, or `null` when it was never asked for. */
  stateOf: (url: string) => LinkPreviewState | null;
  /** Asks for `url`'s preview (once; a failure is retried after a while). */
  request: (url: string) => void;
  /** Calls `listener` when `url`'s preview changes; returns the unsubscribe. */
  subscribe: (url: string, listener: () => void) => () => void;
}

export type FetchLinkPreview = (url: string) => Promise<LinkPreview>;

export interface LinkPreviewCacheOptions {
  /** Requests running at the same time. */
  maxConcurrent?: number;
  /** How long a failed URL is not asked again (ms). */
  retryAfterMs?: number;
  /** Clock (ms), for tests. */
  now?: () => number;
}

/** Previews never fetched (tests, an editor with no app around it). */
export const NO_LINK_PREVIEWS: LinkPreviewSource = {
  stateOf: () => null,
  request: () => undefined,
  subscribe: () => () => undefined
};

const DEFAULT_MAX_CONCURRENT = 4;
const DEFAULT_RETRY_AFTER_MS = 10 * 60 * 1000;
/** Entries kept before settled, unwatched ones are dropped. */
const MAX_ENTRIES = 1000;

interface Entry {
  state: LinkPreviewState;
  /** When the last request settled (ms). */
  settledAt: number;
}

const LOADING: LinkPreviewState = { status: LINK_PREVIEW_STATUSES.loading };
const FAILED: LinkPreviewState = { status: LINK_PREVIEW_STATUSES.failed };

export function createLinkPreviewCache(
  fetchPreview: FetchLinkPreview,
  options: LinkPreviewCacheOptions = {}
): LinkPreviewSource {
  const maxConcurrent = options.maxConcurrent ?? DEFAULT_MAX_CONCURRENT;
  const retryAfterMs = options.retryAfterMs ?? DEFAULT_RETRY_AFTER_MS;
  const now = options.now ?? (() => Date.now());
  const entries = new Map<string, Entry>();
  const listeners = new Map<string, Set<() => void>>();
  const queue: string[] = [];
  let running = 0;

  const notify = (key: string) => {
    for (const listener of [...(listeners.get(key) ?? [])]) {
      listener();
    }
  };

  const settle = (key: string, state: LinkPreviewState) => {
    entries.set(key, { state, settledAt: now() });
    notify(key);
  };

  const evict = () => {
    if (entries.size <= MAX_ENTRIES) {
      return;
    }
    for (const [key, entry] of entries) {
      if (entries.size <= MAX_ENTRIES) {
        return;
      }
      if (entry.state !== LOADING && !listeners.has(key)) {
        entries.delete(key);
      }
    }
  };

  const pump = () => {
    while (running < maxConcurrent && queue.length > 0) {
      const key = queue.shift();
      if (key === undefined) {
        return;
      }
      running += 1;
      fetchPreview(key)
        .then(
          preview =>
            settle(key, { status: LINK_PREVIEW_STATUSES.ready, preview }),
          () => settle(key, FAILED)
        )
        .finally(() => {
          running -= 1;
          evict();
          pump();
        });
    }
  };

  return {
    stateOf: url => entries.get(previewKeyOf(url))?.state ?? null,
    request: url => {
      const key = previewKeyOf(url);
      const entry = entries.get(key);
      if (
        entry &&
        !(entry.state === FAILED && now() - entry.settledAt >= retryAfterMs)
      ) {
        return;
      }
      entries.set(key, { state: LOADING, settledAt: now() });
      queue.push(key);
      pump();
    },
    subscribe: (url, listener) => {
      const key = previewKeyOf(url);
      const set = listeners.get(key) ?? new Set();
      set.add(listener);
      listeners.set(key, set);
      return () => {
        set.delete(listener);
        if (set.size === 0 && listeners.get(key) === set) {
          listeners.delete(key);
        }
      };
    }
  };
}
