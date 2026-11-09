/**
 * Artwork for callout emoji icons: Iconify's `fluent-emoji-flat` collection.
 *
 * The collection is a ~9 MB JSON chunk, so it is imported on demand and cached
 * for the rest of the session. Components subscribe through
 * `useEmojiArtStatus` and reserve the glyph box until it lands.
 *
 * Iconify's offline build is used deliberately: the online build would fall
 * back to `api.iconify.design` for a name it cannot find, and the production
 * CSP forbids that request.
 */
import { useSyncExternalStore } from 'react';
import { addCollection } from '@iconify/react/dist/offline';
import type { IconifyJSON } from '@iconify/react/dist/offline';

export const EMOJI_ICON_PREFIX = 'fluent-emoji-flat';

export type EmojiArtStatus = 'idle' | 'loading' | 'ready' | 'failed';

let collection: IconifyJSON | null = null;
let status: EmojiArtStatus = 'idle';
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function setStatus(next: EmojiArtStatus) {
  status = next;
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getStatus(): EmojiArtStatus {
  return status;
}

/** Loads the collection once; a failure leaves callers on the line-icon fallback. */
export function loadEmojiArt(): Promise<void> {
  loading ??= import('@iconify-json/fluent-emoji-flat/icons.json')
    .then(module => {
      collection = module.default;
      addCollection(collection);
      setStatus('ready');
    })
    .catch(() => {
      loading = null;
      setStatus('failed');
    });
  if (status === 'idle') {
    setStatus('loading');
  }
  return loading;
}

/** The artwork state, re-rendering the caller when it changes. */
export function useEmojiArtStatus(): EmojiArtStatus {
  return useSyncExternalStore(subscribe, getStatus, () => 'idle' as const);
}

/** Whether the collection can draw this name. False until the art loads. */
export function hasEmojiArt(name: string): boolean {
  if (collection === null) {
    return false;
  }
  return (
    collection.icons[name] !== undefined ||
    collection.aliases?.[name] !== undefined
  );
}
