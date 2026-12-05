import { Icon as IconifyIcon } from '@iconify/react/dist/offline';
import { Icon } from '@/shared/ui/atoms/icon';
import {
  isLegacyCalloutIcon,
  isLiteralEmojiToken,
  resolveCalloutIconName
} from '../../model/callout';
import type { CalloutIcon } from '../../model/callout';
import { isCatalogEmoji } from '../emoji/emoji-catalog';
import {
  EMOJI_ICON_PREFIX,
  hasEmojiArt,
  useEmojiArtStatus
} from '../emoji/emoji-art';
import './callout-icon-glyph.css';

export interface CalloutIconGlyphProps {
  icon: CalloutIcon;
  /** Width and height of the glyph, in pixels. */
  size: number;
}

/**
 * Draws a callout icon: emoji artwork for a catalog name or a legacy token
 * (which resolves to its emoji), the system font for a literal emoji typed
 * into the source, and the default icon for anything else.
 *
 * A catalog emoji reserves its box until the artwork chunk lands, so the header
 * never shifts. If the chunk cannot load at all, a legacy token falls back to
 * its line icon and every other name to the default one.
 */
export function CalloutIconGlyph({ icon, size }: CalloutIconGlyphProps) {
  const status = useEmojiArtStatus();
  const name = resolveCalloutIconName(icon);

  if (isCatalogEmoji(name)) {
    if (status === 'failed') {
      return (
        <Icon name={isLegacyCalloutIcon(icon) ? icon : 'info'} size={size} />
      );
    }
    if (status !== 'ready' || !hasEmojiArt(name)) {
      return (
        <span
          className="callout-icon-glyph__pending"
          style={{ width: size, height: size }}
          aria-hidden="true"
        />
      );
    }
    return (
      <IconifyIcon
        icon={`${EMOJI_ICON_PREFIX}:${name}`}
        width={size}
        height={size}
        aria-hidden="true"
      />
    );
  }

  if (isLiteralEmojiToken(icon)) {
    // A literal emoji typed into the marker: the system emoji font draws it.
    return (
      <span
        className="callout-icon-glyph__char"
        style={{ fontSize: size }}
        aria-hidden="true"
      >
        {icon}
      </span>
    );
  }

  return <Icon name="info" size={size} />;
}
