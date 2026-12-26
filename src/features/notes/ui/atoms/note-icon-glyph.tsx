import {
  NOTE_ICON_VIEW_BOX,
  resolveNoteIconColor,
  resolveNoteIconEntry
} from '../../model/note-icon';
import './note-icon-glyph.css';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

export interface NoteIconGlyphProps {
  icon?: string | null;
  color?: string | null;
  size?: number;
  className?: string;
}

/**
 * Decorative Phosphor Duotone icon for a note, tinted by its palette color.
 * Label the interactive parent control instead.
 */
export function NoteIconGlyph({
  icon,
  color,
  size = 16,
  className
}: NoteIconGlyphProps) {
  const entry = resolveNoteIconEntry(icon);
  const resolvedColor = resolveNoteIconColor(color);
  const classes = ['note-icon-glyph'];
  if (className) {
    classes.push(className);
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox={NOTE_ICON_VIEW_BOX}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className={classes.join(' ')}
      data-icon-color={resolvedColor}
    >
      {entry.bg.map((pathData, index) => (
        <path key={`bg-${index}`} d={pathData} opacity="0.22" />
      ))}
      {entry.fg.map((pathData, index) => (
        <path key={`fg-${index}`} d={pathData} />
      ))}
    </svg>
  );
}

/**
 * Builds the same Phosphor Duotone note icon in the DOM for non-React surfaces
 * (such as TipTap page-link blocks).
 */
export function createNoteIconElement(
  doc: Document,
  options: {
    icon?: string | null;
    color?: string | null;
    size?: number;
    className?: string;
  } = {}
): SVGSVGElement {
  const entry = resolveNoteIconEntry(options.icon);
  const resolvedColor = resolveNoteIconColor(options.color);
  const svg = doc.createElementNS(SVG_NAMESPACE, 'svg');
  const classes = ['note-icon-glyph'];
  if (options.className) {
    classes.push(options.className);
  }
  svg.setAttribute('class', classes.join(' '));
  svg.setAttribute('data-icon-color', resolvedColor);
  svg.setAttribute('viewBox', NOTE_ICON_VIEW_BOX);
  if (options.size !== undefined) {
    svg.setAttribute('width', String(options.size));
    svg.setAttribute('height', String(options.size));
  }
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const pathData of entry.bg) {
    const bgPath = doc.createElementNS(SVG_NAMESPACE, 'path');
    bgPath.setAttribute('d', pathData);
    bgPath.setAttribute('opacity', '0.22');
    svg.append(bgPath);
  }
  for (const pathData of entry.fg) {
    const fgPath = doc.createElementNS(SVG_NAMESPACE, 'path');
    fgPath.setAttribute('d', pathData);
    svg.append(fgPath);
  }
  return svg;
}
