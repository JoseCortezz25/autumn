import { IconButton } from '@/shared/ui/atoms/icon-button';
import './zoom-indicator.css';

export interface ZoomIndicatorLabels {
  region: string;
  zoomIn: string;
  zoomOut: string;
  resetZoom: string;
  level: (percent: number) => string;
}

export interface ZoomIndicatorProps {
  percent: number;
  isDefault: boolean;
  canZoomIn: boolean;
  canZoomOut: boolean;
  labels: ZoomIndicatorLabels;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
  onFocusCapture?: () => void;
  onBlurCapture?: () => void;
}

/**
 * Compact zoom HUD showing `-`, the current zoom percentage (click to reset to
 * 100%), and `+`. Pure molecule: the parent positions and shows/hides it.
 */
export function ZoomIndicator({
  percent,
  isDefault,
  canZoomIn,
  canZoomOut,
  labels,
  onZoomIn,
  onZoomOut,
  onReset,
  onPointerEnter,
  onPointerLeave,
  onFocusCapture,
  onBlurCapture
}: ZoomIndicatorProps) {
  const levelText = labels.level(percent);

  return (
    <div
      className="zoom-indicator"
      role="group"
      aria-label={labels.region}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onFocusCapture={onFocusCapture}
      onBlurCapture={onBlurCapture}
    >
      <IconButton
        icon="minus"
        size="sm"
        label={labels.zoomOut}
        disabled={!canZoomOut}
        onClick={onZoomOut}
      />
      <button
        type="button"
        className="zoom-indicator__level"
        title={labels.resetZoom}
        aria-label={labels.resetZoom}
        disabled={isDefault}
        onClick={onReset}
      >
        <span role="status" aria-live="polite" aria-atomic="true">
          {levelText}
        </span>
      </button>
      <IconButton
        icon="plus"
        size="sm"
        label={labels.zoomIn}
        disabled={!canZoomIn}
        onClick={onZoomIn}
      />
    </div>
  );
}
