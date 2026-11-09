/**
 * The callout emoji catalog: every name of the Iconify `fluent-emoji-flat`
 * collection, grouped into the categories the picker shows.
 *
 * `data/fluent-emoji-categories.json` is generated once by
 * `scripts/generate-emoji-categories.mjs` and committed, so neither the build
 * nor the app ever asks the network for it. The artwork itself lives in the
 * package and is loaded by `emoji-art.ts`.
 */
import catalogData from '../../data/fluent-emoji-categories.json';

export interface EmojiCategory {
  /** Slug used as the tab key, e.g. `smileys-emotion`. */
  id: string;
  icons: ReadonlyArray<string>;
}

const catalog = catalogData as {
  prefix: string;
  categories: ReadonlyArray<EmojiCategory>;
};

export const EMOJI_CATEGORIES: ReadonlyArray<EmojiCategory> =
  catalog.categories;

const nameToCategory = new Map<string, string>();
for (const category of EMOJI_CATEGORIES) {
  for (const name of category.icons) {
    nameToCategory.set(name, category.id);
  }
}

/** How many matches the search returns before asking for a narrower query. */
export const EMOJI_SEARCH_LIMIT = 120;

/** Display text for a catalog name: `light-bulb` reads as `light bulb`. */
export function emojiLabel(name: string): string {
  return name.replace(/-/g, ' ');
}

/** Whether the token is a name this catalog can render. */
export function isCatalogEmoji(name: string): boolean {
  return nameToCategory.has(name);
}

/**
 * Search over the catalog names. Every whitespace-separated word of the query
 * has to appear in the name, which makes `smile cat` and `cat smile` the same
 * query, and a single word behaves like a plain filter.
 */
export function searchEmojiNames(query: string): ReadonlyArray<string> {
  const words = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(word => word !== '');
  if (words.length === 0) {
    return [];
  }
  const matches: string[] = [];
  for (const [name] of nameToCategory) {
    const haystack = name.replace(/-/g, ' ');
    if (words.every(word => haystack.includes(word))) {
      matches.push(name);
      if (matches.length === EMOJI_SEARCH_LIMIT) {
        break;
      }
    }
  }
  return matches;
}
