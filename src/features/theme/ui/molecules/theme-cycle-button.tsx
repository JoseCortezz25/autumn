import { IconButton } from '@/shared/ui/atoms/icon-button';
import type { IconName } from '@/shared/ui/atoms/icon';
import { THEME_MODES, nextThemeMode } from '../../model/theme-mode';
import type { ThemeMode } from '../../model/theme-mode';
import { themeMessages } from '../../messages';

const MODE_ICONS: Record<ThemeMode, IconName> = {
  [THEME_MODES.light]: 'sun',
  [THEME_MODES.dark]: 'moon',
  [THEME_MODES.system]: 'monitor'
};

const MODE_LABELS: Record<ThemeMode, string> = {
  [THEME_MODES.light]: themeMessages.light,
  [THEME_MODES.dark]: themeMessages.dark,
  [THEME_MODES.system]: themeMessages.system
};

export interface ThemeCycleButtonProps {
  mode: ThemeMode;
  className?: string;
  onChange: (mode: ThemeMode) => void;
}

/** One button for the theme: its icon shows the current mode, a click moves to the next. */
export function ThemeCycleButton({
  mode,
  className,
  onChange
}: ThemeCycleButtonProps) {
  const next = nextThemeMode(mode);
  return (
    <IconButton
      icon={MODE_ICONS[mode]}
      label={themeMessages.cycle(MODE_LABELS[mode], MODE_LABELS[next])}
      className={className}
      onClick={() => onChange(next)}
    />
  );
}
