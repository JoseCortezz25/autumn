/**
 * Tags of tests that describe one platform only. `playwright.config.ts` drops
 * them from the other project, so they are not reported as skipped there.
 */
export const LINUX_ONLY = '@linux-only';
export const WINDOWS_ONLY = '@windows-only';
