import { useRef, useState } from 'react';
import { MenuPopover } from '@/shared/ui/molecules/menu-popover';
import type { MenuEntry } from '@/shared/ui/molecules/menu-popover';
import { CalloutIconGlyph } from '../atoms/callout-icon-glyph';
import { EmojiPicker } from './emoji-picker';
import type { EmojiPickerLabels } from './emoji-picker';
import { CALLOUT_COLOR_ORDER } from '../../model/callout';
import type { CalloutMarker } from '../../model/callout';
import './callout-header.css';

export interface CalloutHeaderLabels {
  styleLabel: string;
  colorGroup: string;
  /** Accessible name of the icon box that opens the picker. */
  iconLabel: string;
  colors: Record<CalloutMarker['color'], string>;
  picker: EmojiPickerLabels;
}

export interface CalloutHeaderProps {
  marker: CalloutMarker;
  labels: CalloutHeaderLabels;
  /** Receives the whole new marker; the caller rewrites only the marker line. */
  onChange: (marker: CalloutMarker) => void;
  /**
   * Called when the empty background of the header is clicked, which is how a
   * callout without body text gets a line to type in. The marker line itself is
   * never a caret target: its text is hidden behind this header.
   */
  onActivate?: () => void;
}

/**
 * Header of a callout in live preview: the icon on the left, which opens the
 * emoji picker, and a quiet control on the right that opens the color menu.
 * The editor places it over the first body line.
 */
export function CalloutHeader({
  marker,
  labels,
  onChange,
  onActivate
}: CalloutHeaderProps) {
  const [isPickerOpen, setPickerOpen] = useState(false);
  const iconTriggerRef = useRef<HTMLButtonElement>(null);

  const colorEntries: MenuEntry[] = [
    { kind: 'heading', id: 'color-heading', label: labels.colorGroup },
    ...CALLOUT_COLOR_ORDER.map((color): MenuEntry => ({
      kind: 'item',
      id: `color-${color}`,
      label: labels.colors[color],
      swatch: `var(--color-highlight-${color}-text)`,
      isChecked: marker.color === color,
      onSelect: () => onChange({ ...marker, color })
    }))
  ];

  const pickerEntries: MenuEntry[] = [
    {
      kind: 'custom',
      id: 'icon-picker',
      render: close => (
        <EmojiPicker
          selectedIcon={marker.icon}
          labels={labels.picker}
          onSelect={icon => {
            onChange({ ...marker, icon });
            close();
          }}
        />
      )
    }
  ];

  return (
    <div
      className="callout-header"
      onClick={event => {
        if (event.target === event.currentTarget) {
          onActivate?.();
        }
      }}
    >
      <button
        ref={iconTriggerRef}
        type="button"
        className="callout-header__icon"
        title={labels.iconLabel}
        aria-label={labels.iconLabel}
        aria-haspopup="dialog"
        aria-expanded={isPickerOpen}
        onClick={event => {
          event.stopPropagation();
          setPickerOpen(isOpen => !isOpen);
        }}
      >
        <CalloutIconGlyph icon={marker.icon} size={18} />
      </button>
      <MenuPopover
        triggerLabel={labels.iconLabel}
        entries={pickerEntries}
        role="dialog"
        panelClassName="emoji-picker__panel"
        showTrigger={false}
        anchorRef={iconTriggerRef}
        isOpen={isPickerOpen}
        onOpenChange={setPickerOpen}
      />
      <MenuPopover
        triggerLabel={labels.styleLabel}
        triggerIcon="pencil"
        triggerClassName="callout-header__control"
        entries={colorEntries}
      />
    </div>
  );
}
