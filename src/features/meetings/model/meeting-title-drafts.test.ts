import { describe, expect, it, vi } from 'vitest';
import { createMeetingTitleDrafts } from './meeting-title-drafts';
import type { RenameMeeting } from './meeting-title-drafts';

const ID = 'meeting-1';

/** A rename of a meeting that no longer exists fails with `'gone'` here. */
const isGone = (error: unknown) => error === 'gone';

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe('meeting title drafts', () => {
  it('keeps a title whose rename failed until a later rename succeeds', async () => {
    const rename = vi
      .fn<RenameMeeting<string>>()
      .mockRejectedValueOnce(new Error('storage'))
      .mockResolvedValueOnce('saved');
    const store = createMeetingTitleDrafts(rename, isGone);
    expect(await store.commit(ID, 'Planning')).toBeNull();
    expect(store.failed(ID)).toBe('Planning');
    expect(await store.commit(ID, 'Planning 2')).toBe('saved');
    expect(store.failed(ID)).toBeUndefined();
    expect(store.size()).toBe(0);
  });

  it('runs renames of a meeting in order and reuses the one queued', async () => {
    const first = deferred<string>();
    const rename = vi
      .fn<RenameMeeting<string>>()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce('second');
    const store = createMeetingTitleDrafts(rename, isGone);
    const a = store.commit(ID, 'A');
    const b = store.commit(ID, 'B');
    expect(store.commit(ID, 'B')).toBe(b);
    await Promise.resolve();
    expect(rename).toHaveBeenCalledTimes(1);
    first.resolve('first');
    expect(await a).toBe('first');
    expect(await b).toBe('second');
    expect(rename.mock.calls).toEqual([
      [ID, 'A'],
      [ID, 'B']
    ]);
  });

  it('flushAll waits for renames in flight and retries kept titles', async () => {
    const running = deferred<string>();
    const rename = vi
      .fn<RenameMeeting<string>>()
      .mockRejectedValueOnce(new Error('storage'))
      .mockReturnValueOnce(running.promise)
      .mockResolvedValue('retried');
    const store = createMeetingTitleDrafts(rename, isGone);
    await store.commit('meeting-2', 'Kept');
    void store.commit(ID, 'Running');
    let isDone = false;
    const flushed = store.flushAll().then(() => {
      isDone = true;
    });
    await Promise.resolve();
    expect(isDone).toBe(false);
    running.resolve('saved');
    await flushed;
    expect(rename).toHaveBeenLastCalledWith('meeting-2', 'Kept');
    expect(store.size()).toBe(0);
  });

  it('drop forgets a kept title', async () => {
    const store = createMeetingTitleDrafts(
      vi.fn<RenameMeeting<string>>().mockRejectedValue(new Error('storage')),
      isGone
    );
    await store.commit(ID, 'Planning');
    store.drop(ID);
    expect(store.failed(ID)).toBeUndefined();
  });

  it('never retries a failed title over a newer one queued meanwhile', async () => {
    const rename = vi
      .fn<RenameMeeting<string>>()
      .mockRejectedValueOnce(new Error('storage'))
      .mockResolvedValue('saved');
    const store = createMeetingTitleDrafts(rename, isGone);
    await store.commit(ID, 'X');
    // The close flush starts first; a block then commits the newer title.
    const flushed = store.flushAll();
    const newer = store.commit(ID, 'Y');
    await Promise.all([flushed, newer]);
    expect(rename.mock.calls).toEqual([
      [ID, 'X'],
      [ID, 'Y']
    ]);
    expect(store.failed(ID)).toBeUndefined();
  });

  it('keeps only the newest title when an older rename fails after it was queued', async () => {
    const first = deferred<string>();
    const rename = vi
      .fn<RenameMeeting<string>>()
      .mockReturnValueOnce(first.promise)
      .mockRejectedValueOnce(new Error('storage'));
    const store = createMeetingTitleDrafts(rename, isGone);
    const older = store.commit(ID, 'X');
    const newer = store.commit(ID, 'Y');
    first.reject(new Error('storage'));
    await Promise.all([older, newer]);
    expect(store.failed(ID)).toBe('Y');
  });

  it('keeps nothing when the meeting no longer exists', async () => {
    const rename = vi.fn<RenameMeeting<string>>().mockRejectedValue('gone');
    const store = createMeetingTitleDrafts(rename, isGone);
    expect(await store.commit(ID, 'Planning')).toBeNull();
    expect(store.failed(ID)).toBeUndefined();
    expect(store.size()).toBe(0);
    await store.flushAll();
    expect(rename).toHaveBeenCalledTimes(1);
  });
});
