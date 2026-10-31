import type { ReactNode } from 'react';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import './app-title-bar.css';

export interface TitleBarPanelToggle {
  /** `id` of the notes panel the toggle shows/hides. */
  panelId: string;
  isPanelCollapsed: boolean;
  label: string;
  keyShortcuts: string;
  onToggle: () => void;
}

export interface TitleBarSplitToggle {
  /** The split pair is on screen (the button closes it). */
  isActive: boolean;
  /** It can pair two notes or close the split; otherwise it explains why not. */
  isEnabled: boolean;
  label: string;
  onToggle: () => void;
}

export interface AppTitleBarProps {
  /**
   * macOS overlay title bar: the traffic lights sit on this row (their space
   * is reserved on the left) and the empty parts drag the window. Elsewhere
   * the native title bar stays and this is just the first row.
   */
  isOverlay: boolean;
  panelToggle: TitleBarPanelToggle;
  /** The tab strip; `null` with no tabs open. */
  tabStrip: ReactNode;
  /** `null`: no split control (no tabs open). */
  splitToggle: TitleBarSplitToggle | null;
}

const DRAG_REGION = { 'data-tauri-drag-region': '' } as const;

/**
 * Top row of the window: [traffic lights][panel toggle][tabs …][split].
 * Only the bar itself, the traffic-light gap and the spacer are drag regions;
 * buttons and tabs never are (Tauri also skips interactive elements).
 */
export function AppTitleBar({
  isOverlay,
  panelToggle,
  tabStrip,
  splitToggle
}: AppTitleBarProps) {
  const dragRegion = isOverlay ? DRAG_REGION : {};
  const splitClasses = ['title-bar__split'];
  if (splitToggle?.isActive) {
    splitClasses.push('title-bar__split--active');
  }
  return (
    <div
      className={isOverlay ? 'title-bar title-bar--overlay' : 'title-bar'}
      {...dragRegion}
    >
      {isOverlay ? (
        <div className="title-bar__traffic-lights" {...dragRegion} />
      ) : null}
      <IconButton
        icon="sidebar"
        label={panelToggle.label}
        aria-keyshortcuts={panelToggle.keyShortcuts}
        aria-expanded={!panelToggle.isPanelCollapsed}
        aria-controls={panelToggle.panelId}
        className="title-bar__panel-toggle"
        onClick={panelToggle.onToggle}
      />
      {tabStrip ?? <div className="title-bar__spacer" {...dragRegion} />}
      {splitToggle ? (
        <IconButton
          icon={splitToggle.isActive ? 'unsplit' : 'splitView'}
          label={splitToggle.label}
          aria-pressed={splitToggle.isActive}
          // `aria-disabled` keeps the explaining tooltip reachable.
          aria-disabled={splitToggle.isEnabled ? undefined : true}
          className={splitClasses.join(' ')}
          onClick={() => {
            if (splitToggle.isEnabled) {
              splitToggle.onToggle();
            }
          }}
        />
      ) : null}
    </div>
  );
}
