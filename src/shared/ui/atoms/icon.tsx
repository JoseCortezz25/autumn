import type { SVGProps } from 'react';

const ICON_PATHS = {
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  maximize: 'M5 5h14v14H5z',
  home: 'M3.5 10.5L12 3.5l8.5 7M5.5 9v10.5h4.75V14.5h3.5v5h4.75V9',
  folderPlus:
    'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 11v5M9.5 13.5h5',
  /** A folder with an arrow into it: "move to" a group. */
  folderMove:
    'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM8.5 13.5h7M13 11l2.5 2.5L13 16',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  chevronRight: 'M9 6l6 6-6 6',
  more: 'M4.5 12h1M11.5 12h1M18.5 12h1',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  monitor: 'M3 5h18v11H3zM8 20h8M12 16v4',
  pencil: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14',
  download: 'M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14',
  /** A page with a down arrow: "export as a document" (PDF). */
  fileDownload: 'M6 3h9l4 4v14H6zM14 3v5h5M12 10.5v6.5M9.5 14.5L12 17l2.5-2.5',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  note: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5',
  close: 'M6 6l12 12M18 6L6 18',
  chevronLeft: 'M15 6l-6 6 6 6',
  chevronDown: 'M6 9l6 6 6-6',
  chevronUp: 'M6 15l6-6 6 6',
  sidebar:
    'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 4v16',
  settings:
    'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  image:
    'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM21 15l-5-5L5 21',
  check: 'M5 12l5 5 9-10',
  arrowUp: 'M12 19V5M5.5 11.5L12 5l6.5 6.5',
  arrowDown: 'M12 5v14M5.5 12.5L12 19l6.5-6.5',
  keyboard:
    'M4 6h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM7 10h.01M11 10h.01M15 10h.01M8 14h8',
  chart: 'M4 20h16M7 16v-5M12 16V7M17 16v-8',
  graph:
    'M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM7.5 16.6l9-9.2M8 18.3l7 .9M17.6 8.1l-.4 8.8',
  bold: 'M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7.5a3.5 3.5 0 0 1 0 7H7z',
  italic: 'M10 5h8M6 19h8M14 5l-4 14',
  strikethrough:
    'M5 12h14M16.5 7.5C16 6 14.4 5 12.2 5 9.6 5 7.8 6.4 7.8 8.4c0 1.3.7 2.2 2 2.8M8 16.3c.6 1.6 2.2 2.7 4.4 2.7 2.7 0 4.6-1.4 4.6-3.5 0-.9-.3-1.6-.9-2.1',
  underline: 'M7 4v7a5 5 0 0 0 10 0V4M5 20h14',
  highlighter:
    'M15.5 4.5l4 4L12 16l-4-4zM8 12l-2 2v2.5L9.5 13M12 16l-1.5 1.5H8M4 20.5h7M14 20.5h6',
  textColor: 'M6.5 16L12 4l5.5 12M8.5 11.5h7M4 20.5h16',
  link: 'M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1.2 1.2M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1.2-1.2',
  heading1: 'M4 6v12M12 6v12M4 12h8M17 10.5l2.5-1.5V18',
  heading2:
    'M3.5 6v12M11.5 6v12M3.5 12h8M15.5 10.6a2.2 2.2 0 0 1 4.2.9c0 2.1-4.2 3.6-4.2 6.5h4.5',
  heading3:
    'M3.5 6v12M11.5 6v12M3.5 12h8M15.5 9h4.3l-2.5 3.3a2.6 2.6 0 1 1-2 4.4',
  quote: 'M5 5v14M10 8h9M10 12h9M10 16h6',
  listBullet: 'M10 6h10M10 12h10M10 18h10M5 6h.01M5 12h.01M5 18h.01',
  listOrdered:
    'M10 6h10M10 12h10M10 18h10M4 4.5L5.5 4v4.5M4 8.5h3M4 14.2a1.5 1.5 0 0 1 3 .3c0 1-3 1.8-3 3.5h3',
  listTask:
    'M4 5.5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 10 5.5v3A1.5 1.5 0 0 1 8.5 10h-3A1.5 1.5 0 0 1 4 8.5zM5.5 16l1.5 1.5L10 14.5M14 7h6M14 16h6',
  copy: 'M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1zM16 9V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3',
  plug: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4',
  terminal:
    'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM7 10l3 2.5L7 15M12.5 15H17',
  refresh:
    'M20 11a8 8 0 0 0-14.6-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.6 4.5L20 16M20 20v-4h-4',
  fullscreen: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  splitHorizontal:
    'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM3 12h18',
  splitView:
    'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM12 4v16',
  unsplit: 'M9 6l-6 6 6 6M15 6l6 6-6 6M3 12h18',
  sparkles:
    'M10.5 3.5c.6 3.7 2.3 5.4 6 6-3.7.6-5.4 2.3-6 6-.6-3.7-2.3-5.4-6-6 3.7-.6 5.4-2.3 6-6zM18 14.5c.3 1.7 1.1 2.5 2.75 2.75-1.65.25-2.45 1.05-2.75 2.75-.3-1.7-1.1-2.5-2.75-2.75 1.65-.25 2.45-1.05 2.75-2.75z',
  leaf: 'M19.5 4.5C10.5 4.5 5 9 5 15a4 4 0 0 0 4 4c6 0 10.5-5.5 10.5-14.5zM4 20l8.5-8.5',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  alert:
    'M12 9v4M12 17h.01M10.3 3.9L2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  warning:
    'M12 9v4M12 17h.01M10.3 3.9L2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  lightbulb:
    'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01',
  star: 'M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8L12 17l-5.3 2.6 1-5.8-4.2-4.1 5.9-.9z',
  pin: 'M9 4h6l-1 5 3 3v2H7v-2l3-3zM12 14v7',
  typeText: 'M4 6V4h16v2M9 20h6M12 4v16',
  typeNumber: 'M9 3L7 21M17 3l-2 18M4 9h17M3 15h17',
  typeSelect: 'M4 5h16v14H4zM8.5 10.5L12 14l3.5-3.5',
  typeCheckbox: 'M4 4h16v16H4zM8 12l3 3 5-6',
  typeDate: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  /** "Aa": the title (name) column of a database. */
  typeTitle:
    'M3 18l4.5-12 4.5 12M4.7 13.5h5.6M20.5 12v6M20.5 14.75a2.75 2.75 0 1 1-5.5 0 2.75 2.75 0 0 1 5.5 0',
  /** "@": an email column. */
  typeEmail:
    'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM16 12v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1',
  typePhone:
    'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z',
  /** A clock: created / last edited time columns. */
  typeClock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  /** Two sliders: view settings, "edit property". */
  sliders: 'M4 8h9M17 8h3M4 16h3M11 16h9M15 6v4M9 14v4',
  eyeOff:
    'M3 3l18 18M10.6 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-2.6 3.6M6.6 6.6C3.6 8.5 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2',
  /** A column edge with an arrow pointing left / right: insert a column. */
  insertLeft: 'M20 5v14M16 12H5M9 8l-4 4 4 4',
  insertRight: 'M4 5v14M8 12h11M15 8l4 4-4 4',
  /** Up and down arrows: sorting. */
  sort: 'M7 20V4M3.5 7.5L7 4l3.5 3.5M17 4v16M13.5 16.5L17 20l3.5-3.5',
  /** Two arrows turning around: change a type. */
  swap: 'M4 8h13M14 5l3 3-3 3M20 16H7M10 13l-3 3 3 3',
  arrowLeft: 'M19 12H5M11.5 5.5L5 12l6.5 6.5',
  /** An arrow leaving a box: open outside the app. */
  externalLink:
    'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  record: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z',
  stop: 'M7 7h10v10H7z',
  stopSquare:
    'M8 6.5h8A1.5 1.5 0 0 1 17.5 8v8a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 16V8A1.5 1.5 0 0 1 8 6.5z',
  // Solid glyphs (see SOLID_ICONS): two slim capsules and a rounded triangle.
  pause:
    'M8.75 6a1.75 1.75 0 0 1 1.75 1.75v8.5a1.75 1.75 0 0 1-3.5 0v-8.5A1.75 1.75 0 0 1 8.75 6zM15.25 6A1.75 1.75 0 0 1 17 7.75v8.5a1.75 1.75 0 0 1-3.5 0v-8.5A1.75 1.75 0 0 1 15.25 6z',
  play: 'M8.5 7.1v9.8a1.1 1.1 0 0 0 1.68.94l7.84-4.9a1.1 1.1 0 0 0 0-1.88l-7.84-4.9A1.1 1.1 0 0 0 8.5 7.1z',
  grip: 'M7.75 6a1.25 1.25 0 1 0 2.5 0 1.25 1.25 0 1 0-2.5 0M13.75 6a1.25 1.25 0 1 0 2.5 0 1.25 1.25 0 1 0-2.5 0M7.75 12a1.25 1.25 0 1 0 2.5 0 1.25 1.25 0 1 0-2.5 0M13.75 12a1.25 1.25 0 1 0 2.5 0 1.25 1.25 0 1 0-2.5 0M7.75 18a1.25 1.25 0 1 0 2.5 0 1.25 1.25 0 1 0-2.5 0M13.75 18a1.25 1.25 0 1 0 2.5 0 1.25 1.25 0 1 0-2.5 0',
  recordDot: 'M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5z',
  micOff:
    'M3 3l18 18M9 9v2a3 3 0 0 0 5.1 2.1M15 9.3V6a3 3 0 0 0-5.7-1.3M5 11a7 7 0 0 0 11.6 5.2M19 11a7 7 0 0 1-.6 2.8M12 18v3',
  transcript: 'M4 6h16M4 12h10M4 18h13',
  speaker:
    'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10',
  speakerOff: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM16 9.5l5 5M21 9.5l-5 5',
  /** Several people in one room (an in-person meeting). */
  people:
    'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18.5 14.2A6.5 6.5 0 0 1 21.5 20',
  /** A video call (Teams, Meet, Zoom...). */
  videoCall:
    'M4 6.5h10a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 16V8A1.5 1.5 0 0 1 4 6.5zM15.5 10.5l6-3.5v10l-6-3.5',
  /** Expand to the larger layout (arrows apart). */
  expand: 'M14 4h6v6M10 20H4v-6M20 4l-6.5 6.5M4 20l6.5-6.5',
  /** Collapse to the smaller layout (arrows together). */
  collapse: 'M20 4l-6 6M14 5v5h5M4 20l6-6M10 19v-5H5',
  table: 'M4 5h16v14H4zM4 10h16M4 14.5h16M10 10v9',
  database:
    'M12 4c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 7v10c0 1.7 3.6 3 8 3s8-1.3 8-3V7M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  columns2: 'M4 5h16v14H4zM12 5v14',
  columns3: 'M3 5h18v14H3zM9 5v14M15 5v14',
  columns4: 'M3 5h18v14H3zM7.5 5v14M12 5v14M16.5 5v14',
  columns5: 'M2.5 5h19v14h-19zM6.3 5v14M10.1 5v14M13.9 5v14M17.7 5v14',
  /** A table whose first row is a header (filled band). */
  headerRow: 'M4 5h16v14H4zM4 10h16M4 7.5h16M4 14.5h16M10 10v9',
  /** A table whose first column is a header (filled band). */
  headerColumn: 'M4 5h16v14H4zM10 5v14M7 5v14M10 12h10M15 5v14',
  /** A paint roller (row and column colors). */
  paint: 'M5 4h12v5H5zM17 6.5h2.5v5H11v3M10 14.5h2V20h-2z',
  /** A circled cross (clear contents). */
  clear: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5l5 5M14.5 9.5l-5 5',
  /** Arrows out to both sides (fit to width). */
  fitWidth: 'M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4'
} as const;

export type IconName = keyof typeof ICON_PATHS;

/** Glyphs drawn as filled shapes: a stroke would make them heavy and blocky. */
const SOLID_ICONS: ReadonlySet<IconName> = new Set<IconName>(['pause', 'play']);

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: IconName;
  size?: number;
}

/**
 * The path data of a stroke icon (24×24 view box), for code that draws
 * icons without React (editor menus built in the DOM).
 */
export function iconPath(name: IconName): string {
  return ICON_PATHS[name];
}

/** Decorative stroke (or solid) icon; label the interactive parent instead. */
export function Icon({ name, size = 16, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={SOLID_ICONS.has(name) ? 'currentColor' : 'none'}
      stroke={SOLID_ICONS.has(name) ? 'none' : 'currentColor'}
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}
