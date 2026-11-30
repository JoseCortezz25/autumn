/**
 * Link chips: which bare URLs show as a chip, the URL a chip opens and
 * previews, and the readable name a chip shows until (or instead of) the
 * page's title: the site plus the last meaningful part of the address.
 */

/** The name a chip derives from its URL (`sharepoint.com` · `01_GENERAL INFO`). */
export interface DerivedLinkName {
  /** The site: the host without `www.`, reduced to its registrable domain. */
  site: string;
  /** The last meaningful path (or query path) segment, decoded; `null`: none. */
  detail: string | null;
}

const HTTP_URL = /^https?:\/\//i;
const WWW_URL = /^www\./i;

/**
 * The absolute `http(s)` URL a bare link (`https://…`, `www.…`) opens and
 * previews, or `null` when it is not chip material (`mailto:`, emails,
 * other schemes, unparsable text). `www.` links get `https://`, as pasted
 * `www.` links do.
 */
export function chipTargetOf(href: string): string | null {
  let candidate: string | null = null;
  if (HTTP_URL.test(href)) {
    candidate = href;
  } else if (WWW_URL.test(href)) {
    candidate = `https://${href}`;
  }
  if (candidate === null) {
    return null;
  }
  try {
    const url = new URL(candidate);
    return (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.hostname !== ''
      ? url.href
      : null;
  } catch {
    return null;
  }
}

/** The URL a preview is cached under: the target without its fragment. */
export function previewKeyOf(target: string): string {
  const hash = target.indexOf('#');
  return hash === -1 ? target : target.slice(0, hash);
}

/** Second-level labels of country domains (`bbc.co.uk`, `gob.mx`). */
const COUNTRY_SECOND_LEVELS: ReadonlySet<string> = new Set([
  'ac',
  'co',
  'com',
  'edu',
  'gob',
  'go',
  'gov',
  'ltd',
  'mil',
  'ne',
  'net',
  'nom',
  'or',
  'org',
  'plc',
  'sch'
]);

const IPV4_HOST = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/**
 * The readable site of `hostname`: without `www.`, reduced to its
 * registrable domain (`contoso.sharepoint.com` → `sharepoint.com`,
 * `news.bbc.co.uk` → `bbc.co.uk`). Addresses and single labels stay as is.
 */
export function readableSite(hostname: string): string {
  const host = hostname
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^www\d*\./, '');
  if (host.startsWith('[') || IPV4_HOST.test(host) || !host.includes('.')) {
    return host;
  }
  const labels = host.split('.');
  const top = labels[labels.length - 1];
  const second = labels[labels.length - 2];
  const keep = top.length === 2 && COUNTRY_SECOND_LEVELS.has(second) ? 3 : 2;
  return labels.slice(-keep).join('.');
}

/** Page names that say nothing about what the link points to. */
const GENERIC_SEGMENTS: ReadonlySet<string> = new Set([
  'allitems',
  'default',
  'edit',
  'forms',
  'home',
  'index',
  'main',
  'open',
  'page',
  'preview',
  'show',
  'start',
  'view',
  'viewer'
]);

/** Extensions of web pages (dropped from the name: `about.html` → `about`). */
const PAGE_EXTENSION = /\.(?:html?|aspx?|php\d?|jsp|cfm|cgi)$/i;

/** Query parameters that commonly hold a path (SharePoint's `id`, `path`...). */
const PATH_PARAMETERS: ReadonlyArray<string> = [
  'id',
  'path',
  'rootfolder',
  'folder',
  'file',
  'dir',
  'p'
];

/** Longest detail shown, in characters (the chip ellipsizes anyway). */
const MAX_DETAIL_CHARS = 80;

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** An id, hash or token: long, unreadable mixes of letters and digits. */
function isOpaqueToken(segment: string): boolean {
  if (/^[0-9a-f]{16,}$/i.test(segment)) {
    return true;
  }
  if (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      segment
    )
  ) {
    return true;
  }
  const digits = segment.replace(/\D/g, '').length;
  return (
    segment.length >= 16 &&
    /^[A-Za-z0-9_-]+$/.test(segment) &&
    digits >= 3 &&
    /[a-z]/.test(segment) &&
    /[A-Z]/.test(segment)
  );
}

/** The segment as shown, or `null` when it is not meaningful. */
function meaningfulSegment(raw: string): string | null {
  const text = decodeSegment(raw).replace(/\s+/g, ' ').trim();
  const name = text.replace(PAGE_EXTENSION, '');
  const letters = name.replace(/[^\p{L}\p{N}]/gu, '');
  if (
    letters.length < 2 ||
    GENERIC_SEGMENTS.has(name.toLowerCase()) ||
    isOpaqueToken(name)
  ) {
    return null;
  }
  return name;
}

/**
 * The last meaningful segment of a `/`-separated path; a number keeps the
 * segment before it (`issues/123`).
 */
function lastMeaningfulOf(path: string): string | null {
  const segments = path
    .split('/')
    .map(meaningfulSegment)
    .filter((segment): segment is string => segment !== null);
  const last = segments[segments.length - 1];
  if (last === undefined) {
    return null;
  }
  const previous = segments[segments.length - 2];
  return /^\d+$/.test(last) && previous !== undefined
    ? `${previous}/${last}`
    : last;
}

/** The last meaningful segment of a path held in the query, if any. */
function queryPathDetail(url: URL): string | null {
  const entries = [...url.searchParams.entries()].map(
    ([key, value]) => [key.toLowerCase(), value] as const
  );
  const ordered = [
    ...PATH_PARAMETERS.flatMap(name => entries.filter(([key]) => key === name)),
    ...entries.filter(
      ([key, value]) => !PATH_PARAMETERS.includes(key) && value.startsWith('/')
    )
  ];
  for (const [, value] of ordered) {
    if (value.includes('/')) {
      const detail = lastMeaningfulOf(value);
      if (detail !== null) {
        return detail;
      }
    }
  }
  return null;
}

function capped(text: string): string {
  const characters = [...text];
  return characters.length > MAX_DETAIL_CHARS
    ? `${characters.slice(0, MAX_DETAIL_CHARS - 1).join('')}…`
    : text;
}

/**
 * The name of a chip whose page title is unknown: the readable site and the
 * last meaningful, percent-decoded segment of the query path (SharePoint
 * folders live in `?id=/sites/…/Folder`) or else of the path. Generic page
 * names (`AllItems.aspx`, `index.html`, `edit`) and opaque ids are skipped.
 */
export function deriveLinkName(target: string): DerivedLinkName {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return { site: target, detail: null };
  }
  const site = readableSite(url.hostname);
  const detail =
    queryPathDetail(url) ?? lastMeaningfulOf(url.pathname.replace(/\/+$/, ''));
  return { site, detail: detail === null ? null : capped(detail) };
}
