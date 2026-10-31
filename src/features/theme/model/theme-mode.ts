export const THEME_MODES = {
  light: 'light',
  dark: 'dark',
  system: 'system'
} as const;

export type ThemeMode = (typeof THEME_MODES)[keyof typeof THEME_MODES];

export const DEFAULT_THEME_MODE: ThemeMode = THEME_MODES.system;

export function isThemeMode(value: unknown): value is ThemeMode {
  return (
    typeof value === 'string' &&
    (Object.values(THEME_MODES) as string[]).includes(value)
  );
}

/** Attribute read by the CSS tokens; `system` lets `prefers-color-scheme` decide live. */
export const THEME_ATTRIBUTE = 'data-theme';

/** Order the one-button theme switch walks through: light → dark → system → light. */
export const THEME_MODE_CYCLE: ReadonlyArray<ThemeMode> = [
  THEME_MODES.light,
  THEME_MODES.dark,
  THEME_MODES.system
];

/** The mode after `mode` in `THEME_MODE_CYCLE` (wraps around). */
export function nextThemeMode(mode: ThemeMode): ThemeMode {
  const index = THEME_MODE_CYCLE.indexOf(mode);
  return THEME_MODE_CYCLE[(index + 1) % THEME_MODE_CYCLE.length] ?? mode;
}
