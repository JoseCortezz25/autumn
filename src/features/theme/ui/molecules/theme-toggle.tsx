import { SegmentedControl } from '@/shared/ui/molecules/segmented-control';
import type { SegmentedOption } from '@/shared/ui/molecules/segmented-control';
import { THEME_MODES } from '../../model/theme-mode';
import type { ThemeMode } from '../../model/theme-mode';
import { themeMessages } from '../../messages';

const OPTIONS: ReadonlyArray<SegmentedOption<ThemeMode>> = [
  { value: THEME_MODES.light, label: themeMessages.light, icon: 'sun' },
  { value: THEME_MODES.dark, label: themeMessages.dark, icon: 'moon' },
  { value: THEME_MODES.system, label: themeMessages.system, icon: 'monitor' }
];

export interface ThemeToggleProps {
  mode: ThemeMode;
  onChange: (mode: ThemeMode) => void;
}

export function ThemeToggle({ mode, onChange }: ThemeToggleProps) {
  return (
    <SegmentedControl
      options={OPTIONS}
      value={mode}
      ariaLabel={themeMessages.label}
      isIconOnly
      onChange={onChange}
    />
  );
}
