import { describe, expect, it } from 'vitest';
import {
  CALLOUT_ICON_ORDER,
  CALLOUT_LEGACY_ICON_ALIASES
} from '../../model/callout';
import {
  EMOJI_CATEGORIES,
  EMOJI_SEARCH_LIMIT,
  emojiLabel,
  isCatalogEmoji,
  searchEmojiNames
} from './emoji-catalog';

const CATALOG_NAMES = EMOJI_CATEGORIES.flatMap(category => category.icons);

describe('emoji catalog', () => {
  it('indexes a name once, across non-empty categories', () => {
    expect(CATALOG_NAMES.length).toBeGreaterThan(1000);
    expect(new Set(CATALOG_NAMES).size).toBe(CATALOG_NAMES.length);
    for (const category of EMOJI_CATEGORIES) {
      expect(category.icons.length, category.id).toBeGreaterThan(0);
    }
  });

  it('keeps every name in the shape the marker parser accepts', () => {
    for (const name of CATALOG_NAMES) {
      expect(name, name).toMatch(/^[a-z0-9][a-z0-9-]*$/);
    }
  });

  it('resolves every legacy line icon to a catalog emoji', () => {
    for (const legacy of CALLOUT_ICON_ORDER) {
      expect(isCatalogEmoji(CALLOUT_LEGACY_ICON_ALIASES[legacy]), legacy).toBe(
        true
      );
    }
  });

  it('reports whether a token is a catalog name', () => {
    expect(isCatalogEmoji('light-bulb')).toBe(true);
    expect(isCatalogEmoji('party-popper')).toBe(true);
    expect(isCatalogEmoji('lightbulb')).toBe(false);
    expect(isCatalogEmoji('not-an-emoji')).toBe(false);
  });
});

describe('searchEmojiNames', () => {
  it('matches a word anywhere in the name', () => {
    expect(searchEmojiNames('bulb')).toContain('light-bulb');
  });

  it('requires every word of the query, in any order', () => {
    expect(searchEmojiNames('face cat')).toEqual(
      searchEmojiNames('cat face')
    );
    expect(searchEmojiNames('cat face')).toContain('cat-face');
  });

  it('returns nothing for an empty or unmatched query', () => {
    expect(searchEmojiNames('   ')).toEqual([]);
    expect(searchEmojiNames('!!!')).toEqual([]);
    expect(searchEmojiNames('zzzz-no-such-emoji')).toEqual([]);
  });

  it('caps the result set', () => {
    expect(searchEmojiNames('a').length).toBeLessThanOrEqual(
      EMOJI_SEARCH_LIMIT
    );
  });
});

describe('emojiLabel', () => {
  it('reads a catalog name as words', () => {
    expect(emojiLabel('light-bulb')).toBe('light bulb');
  });
});
