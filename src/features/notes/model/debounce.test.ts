import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDebouncedAction } from './debounce';

describe('createDebouncedAction', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('runs once after the delay, restarting on each schedule', () => {
    const action = vi.fn();
    const debounced = createDebouncedAction(action, 600);
    debounced.schedule();
    vi.advanceTimersByTime(500);
    debounced.schedule();
    vi.advanceTimersByTime(500);
    expect(action).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(action).toHaveBeenCalledTimes(1);
    expect(debounced.isPending()).toBe(false);
  });

  it('flush runs a pending call immediately and only once', () => {
    const action = vi.fn();
    const debounced = createDebouncedAction(action, 600);
    debounced.flush();
    expect(action).not.toHaveBeenCalled();
    debounced.schedule();
    debounced.flush();
    vi.advanceTimersByTime(1000);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('cancel drops the pending call', () => {
    const action = vi.fn();
    const debounced = createDebouncedAction(action, 600);
    debounced.schedule();
    debounced.cancel();
    vi.advanceTimersByTime(1000);
    expect(action).not.toHaveBeenCalled();
  });
});
