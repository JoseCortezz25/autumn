/**
 * Resolves when `task` settles or after `timeoutMs`, whichever comes first.
 * Never rejects: used to bound "flush before close" work.
 */
export function settleWithin(
  task: Promise<unknown>,
  timeoutMs: number
): Promise<void> {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, timeoutMs);
    task.then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      () => {
        clearTimeout(timer);
        resolve();
      }
    );
  });
}
