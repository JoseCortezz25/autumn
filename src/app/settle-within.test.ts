import { afterEach, describe, expect, it, vi } from 'vitest';
import { settleWithin } from './settle-within';

afterEach(() => {
  vi.useRealTimers();
});

describe('settleWithin', () => {
  it('resolves when the task settles, even if it rejects', async () => {
    await expect(settleWithin(Promise.resolve(1), 1000)).resolves.toBe(
      undefined
    );
    await expect(
      settleWithin(Promise.reject(new Error('x')), 1000)
    ).resolves.toBeUndefined();
  });

  it('gives up after the timeout', async () => {
    vi.useFakeTimers();
    let isDone = false;
    const waiting = settleWithin(new Promise(() => undefined), 500).then(() => {
      isDone = true;
    });
    await vi.advanceTimersByTimeAsync(499);
    expect(isDone).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await waiting;
    expect(isDone).toBe(true);
  });
});
