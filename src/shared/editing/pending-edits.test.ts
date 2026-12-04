import { describe, expect, it } from 'vitest';
import { createPendingEditsRegistry } from './pending-edits';

function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>(done => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('createPendingEditsRegistry', () => {
  it('runs registered flushers until unregistered', async () => {
    const registry = createPendingEditsRegistry();
    let calls = 0;
    const unregister = registry.register(async () => {
      calls += 1;
    });
    await registry.flushAll();
    unregister();
    await registry.flushAll();
    expect(calls).toBe(1);
  });

  it('waits for tracked saves and forgets them once settled', async () => {
    const registry = createPendingEditsRegistry();
    const save = deferred();
    registry.track(save.promise);
    let isFlushed = false;
    const flushing = registry.flushAll().then(() => {
      isFlushed = true;
    });
    await Promise.resolve();
    expect(isFlushed).toBe(false);
    save.resolve();
    await flushing;
    expect(isFlushed).toBe(true);
  });

  it('never rejects when a flusher or a tracked save fails', async () => {
    const registry = createPendingEditsRegistry();
    registry.register(() => Promise.reject(new Error('flush failed')));
    registry.register(() => {
      throw new Error('sync failure');
    });
    registry.track(Promise.reject(new Error('save failed')));
    await expect(registry.flushAll()).resolves.toBeUndefined();
  });
});
