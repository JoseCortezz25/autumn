import { Icon } from '@/shared/ui/atoms/icon';
import { MenuPopover } from '@/shared/ui/molecules/menu-popover';
import type { MenuEntry } from '@/shared/ui/molecules/menu-popover';
import { CALLOUT_COLOR_ORDER, CALLOUT_ICON_ORDER } from '../../model/callout';
import type { CalloutMarker } from '../../model/callout';
import './callout-header.css';

export interface CalloutHeaderLabels {
  styleLabel: string;
  colorGroup: string;
  iconGroup: string;
  colors: Record<CalloutMarker['color'], string>;
  icons: Record<CalloutMarker['icon'], string>;
}

export interface CalloutHeaderProps {
  marker: CalloutMarker;
  labels: CalloutHeaderLabels;
  /** Receives the whole new marker; the caller rewrites only the marker line. */
  onChange: (marker: CalloutMarker) => void;
}

/**
 * Header of a callout in live preview: the icon on the left, and a quiet
 * style control on the right that opens the color and icon menu. The editor
 * places it over the first body line.
 */
export function CalloutHeader({
  marker,
  labels,
  onChange
}: CalloutHeaderProps) {
  const entries: MenuEntry[] = [
    { kind: 'heading', id: 'color-heading', label: labels.colorGroup },
    ...CALLOUT_COLOR_ORDER.map((color): MenuEntry => ({
      kind: 'item',
      id: `color-${color}`,
      label: labels.colors[color],
      swatch: `var(--color-highlight-${color}-text)`,
      isChecked: marker.color === color,
      onSelect: () => onChange({ ...marker, color })
    })),
    { kind: 'separator', id: 'icon-separator' },
    { kind: 'heading', id: 'icon-heading', label: labels.iconGroup },
    ...CALLOUT_ICON_ORDER.map((icon): MenuEntry => ({
      kind: 'item',
      id: `icon-${icon}`,
      label: labels.icons[icon],
      isChecked: marker.icon === icon,
      onSelect: () => onChange({ ...marker, icon })
    }))
  ];

  return (
    <div className="callout-header">
      <span className="callout-header__icon">
        <Icon name={marker.icon} size={18} />
      </span>
      <MenuPopover
        triggerLabel={labels.styleLabel}
        triggerIcon="pencil"
        triggerClassName="callout-header__control"
        entries={entries}
      />
    </div>
  );
}
