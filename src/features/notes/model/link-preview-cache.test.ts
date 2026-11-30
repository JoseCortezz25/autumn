import { describe, expect, it, vi } from 'vitest';
import {
  LINK_PREVIEW_STATUSES,
  createLinkPreviewCache
} from './link-preview-cache';
import type { LinkPreview } from './link-preview-cache';

interface Pending {
  url: string;
  resolve: (preview: LinkPreview) => void;
  reject: (error: unknown) => void;
}

function controlledFetcher() {
  const pending: Pending[] = [];
  const fetchPreview = vi.fn(
    (url: string) =>
      new Promise<LinkPreview>((resolve, reject) => {
        pending.push({ url, resolve, reject });
      })
  );
  return { fetchPreview, pending };
}

/** Lets settled promises run their callbacks. */
async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

const PREVIEW: LinkPreview = { title: 'Example', faviconUrl: null };

describe('createLinkPreviewCache', () => {
  it('requests each URL once and shares the result', async () => {
    const { fetchPreview, pending } = controlledFetcher();
    const cache = createLinkPreviewCache(fetchPreview);
    const listener = vi.fn();
    cache.subscribe('https://a.example/x#one', listener);

    expect(cache.stateOf('https://a.example/x')).toBeNull();
    cache.request('https://a.example/x#one');
    cache.request('https://a.example/x#two');
    cache.request('https://a.example/x');
    expect(fetchPreview).toHaveBeenCalledTimes(1);
    expect(fetchPreview).toHaveBeenCalledWith('https://a.example/x');
    expect(cache.stateOf('https://a.example/x')).toEqual({
      status: LINK_PREVIEW_STATUSES.loading
    });

    pending[0].resolve(PREVIEW);
    await flush();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(cache.stateOf('https://a.example/x#other')).toEqual({
      status: LINK_PREVIEW_STATUSES.ready,
      preview: PREVIEW
    });
    cache.request('https://a.example/x');
    expect(fetchPreview).toHaveBeenCalledTimes(1);
  });

  it('runs at most a few requests at a time', async () => {
    const { fetchPreview, pending } = controlledFetcher();
    const cache = createLinkPreviewCache(fetchPreview, { maxConcurrent: 2 });
    for (const name of ['a', 'b', 'c', 'd']) {
      cache.request(`https://${name}.example/`);
    }
    expect(fetchPreview).toHaveBeenCalledTimes(2);
    pending[0].resolve(PREVIEW);
    await flush();
    expect(fetchPreview).toHaveBeenCalledTimes(3);
    pending[1].reject(new Error('offline'));
    await flush();
    expect(fetchPreview).toHaveBeenCalledTimes(4);
  });

  it('retries a failed URL only after a while', async () => {
    const { fetchPreview, pending } = controlledFetcher();
    let clock = 0;
    const cache = createLinkPreviewCache(fetchPreview, {
      retryAfterMs: 1000,
      now: () => clock
    });
    cache.request('https://down.example/');
    pending[0].reject(new Error('offline'));
    await flush();
    expect(cache.stateOf('https://down.example/')).toEqual({
      status: LINK_PREVIEW_STATUSES.failed
    });
    clock = 999;
    cache.request('https://down.example/');
    expect(fetchPreview).toHaveBeenCalledTimes(1);
    clock = 1000;
    cache.request('https://down.example/');
    expect(fetchPreview).toHaveBeenCalledTimes(2);
  });

  it('stops notifying unsubscribed listeners', async () => {
    const { fetchPreview, pending } = controlledFetcher();
    const cache = createLinkPreviewCache(fetchPreview);
    const listener = vi.fn();
    const unsubscribe = cache.subscribe('https://a.example/', listener);
    cache.request('https://a.example/');
    unsubscribe();
    unsubscribe();
    pending[0].resolve(PREVIEW);
    await flush();
    expect(listener).not.toHaveBeenCalled();
  });
});
