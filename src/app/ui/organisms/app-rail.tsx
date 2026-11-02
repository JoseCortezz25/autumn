import { IconButton } from '@/shared/ui/atoms/icon-button';
import { sharedMessages } from '@/shared/i18n/messages';
import { ThemeCycleButton } from '@/features/theme/ui/molecules/theme-cycle-button';
import type { ThemeMode } from '@/features/theme/model/theme-mode';
import './app-rail.css';

/** Label + `aria-keyshortcuts` of one rail item. */
export interface RailItemLabels {
  label: string;
  keyShortcuts: string;
}

export interface AppRailProps {
  isHome: boolean;
  isGraphOpen: boolean;
  isMeetingsOpen: boolean;
  themeMode: ThemeMode;
  home: RailItemLabels;
  graph: RailItemLabels;
  settings: RailItemLabels;
  meetingsLabel: string;
  onGoHome: () => void;
  onToggleGraph: () => void;
  onToggleMeetings: () => void;
  onThemeChange: (mode: ThemeMode) => void;
  onOpenSettings: () => void;
}

function itemClass(isActive: boolean): string {
  return isActive ? 'app-rail__item app-rail__item--active' : 'app-rail__item';
}

/**
 * Always-visible icon column below the title bar: navigation, theme and
 * settings. The notes panel toggle lives in the title bar; the command
 * palette opens with Cmd/Ctrl+P.
 */
export function AppRail({
  isHome,
  isGraphOpen,
  isMeetingsOpen,
  themeMode,
  home,
  graph,
  settings,
  meetingsLabel,
  onGoHome,
  onToggleGraph,
  onToggleMeetings,
  onThemeChange,
  onOpenSettings
}: AppRailProps) {
  return (
    <nav className="app-rail" aria-label={sharedMessages.chrome.railLabel}>
      <div className="app-rail__group">
        <IconButton
          icon="home"
          label={home.label}
          aria-current={isHome ? 'page' : undefined}
          aria-keyshortcuts={home.keyShortcuts}
          className={itemClass(isHome)}
          onClick={onGoHome}
        />
        <IconButton
          icon="graph"
          label={graph.label}
          aria-pressed={isGraphOpen}
          aria-keyshortcuts={graph.keyShortcuts}
          className={itemClass(isGraphOpen)}
          onClick={onToggleGraph}
        />
        <IconButton
          icon="mic"
          label={meetingsLabel}
          aria-pressed={isMeetingsOpen}
          className={itemClass(isMeetingsOpen)}
          onClick={onToggleMeetings}
        />
      </div>
      <div className="app-rail__group">
        <ThemeCycleButton
          mode={themeMode}
          className={itemClass(false)}
          onChange={onThemeChange}
        />
        <IconButton
          icon="settings"
          label={settings.label}
          aria-keyshortcuts={settings.keyShortcuts}
          aria-haspopup="dialog"
          className={itemClass(false)}
          onClick={onOpenSettings}
        />
      </div>
    </nav>
  );
}
