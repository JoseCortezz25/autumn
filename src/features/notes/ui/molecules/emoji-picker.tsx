import { useEffect, useMemo, useRef, useState } from 'react';
import type { UIEvent } from 'react';
import { CalloutIconGlyph } from '../atoms/callout-icon-glyph';
import { resolveCalloutIconName } from '../../model/callout';
import type { CalloutIcon } from '../../model/callout';
import {
  EMOJI_CATEGORIES,
  emojiLabel,
  searchEmojiNames
} from '../emoji/emoji-catalog';
import { loadEmojiArt } from '../emoji/emoji-art';
import { readRecentEmoji, rememberEmoji } from '../emoji/emoji-recents';
import './emoji-picker.css';

const DEFAULT_TAB = 'smileys-emotion';
const PAGE_SIZE = 120;
/** Distance from the bottom that triggers the next page. */
const PAGE_THRESHOLD = 48;

export interface EmojiPickerLabels {
  searchLabel: string;
  searchPlaceholder: string;
  noResults: string;
  recentsHeading: string;
  /** Localized category names, keyed by category id. */
  categoryNames: Record<string, string>;
}

export interface EmojiPickerProps {
  selectedIcon: CalloutIcon;
  labels: EmojiPickerLabels;
  onSelect: (icon: CalloutIcon) => void;
}

/** Category that holds the current selection, so the picker opens where it is. */
function tabOfIcon(icon: CalloutIcon): string {
  const name = resolveCalloutIconName(icon);
  for (const category of EMOJI_CATEGORIES) {
    if (category.icons.includes(name)) {
      return category.id;
    }
  }
  return DEFAULT_TAB;
}

/**
 * Emoji picker of a callout: a search field, a category row, the recents, and
 * a grid that pages in as it scrolls.
 *
 * It renders inside the popover the header opens, so it owns no positioning.
 * The artwork chunk loads on mount; until then each cell reserves its box.
 */
export function EmojiPicker({
  selectedIcon,
  labels,
  onSelect
}: EmojiPickerProps) {
  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState(() => tabOfIcon(selectedIcon));
  const [recents, setRecents] = useState(readRecentEmoji);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void loadEmojiArt();
  }, []);

  const matches = useMemo(
    () => (query.trim() === '' ? null : searchEmojiNames(query)),
    [query]
  );

  const isSearching = matches !== null;
  const activeCategory = EMOJI_CATEGORIES.find(
    category => category.id === activeTab
  );
  const names = isSearching ? matches : (activeCategory?.icons ?? []);
  const selectedName = resolveCalloutIconName(selectedIcon);

  const visible = names.slice(0, visibleCount);
  const hasMore = names.length > visibleCount;

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
    scrollRef.current?.scrollTo({ top: 0 });
  }, [activeTab, query]);

  function handleScroll(event: UIEvent<HTMLDivElement>) {
    if (!hasMore) {
      return;
    }
    const element = event.currentTarget;
    const remaining =
      element.scrollHeight - element.scrollTop - element.clientHeight;
    if (remaining <= PAGE_THRESHOLD) {
      setVisibleCount(count => count + PAGE_SIZE);
    }
  }

  function select(name: string) {
    setRecents(rememberEmoji(name));
    onSelect(name);
  }

  const showRecents = !isSearching && recents.length > 0;

  return (
    <div className="emoji-picker">
      <input
        className="emoji-picker__search"
        type="search"
        value={query}
        aria-label={labels.searchLabel}
        placeholder={labels.searchPlaceholder}
        onChange={event => setQuery(event.target.value)}
      />

      <div
        className="emoji-picker__tabs"
        role="group"
        aria-label={labels.searchLabel}
      >
        {EMOJI_CATEGORIES.map(category => (
          <button
            key={category.id}
            type="button"
            className={
              activeTab === category.id && !isSearching
                ? 'emoji-picker__tab emoji-picker__tab--active'
                : 'emoji-picker__tab'
            }
            onClick={() => setActiveTab(category.id)}
          >
            {labels.categoryNames[category.id] ?? category.id}
          </button>
        ))}
      </div>

      <div
        ref={scrollRef}
        className="emoji-picker__scroll"
        onScroll={handleScroll}
      >
        {showRecents ? (
          <section className="emoji-picker__section">
            <h3 className="emoji-picker__heading">{labels.recentsHeading}</h3>
            <div className="emoji-picker__grid">
              {recents.map(name => (
                <EmojiCell
                  key={`recent-${name}`}
                  name={name}
                  isSelected={name === selectedName}
                  onSelect={select}
                />
              ))}
            </div>
          </section>
        ) : null}

        <div className="emoji-picker__grid">
          {visible.map(name => (
            <EmojiCell
              key={name}
              name={name}
              isSelected={name === selectedName}
              onSelect={select}
            />
          ))}
        </div>

        {visible.length === 0 ? (
          <p className="emoji-picker__empty">{labels.noResults}</p>
        ) : null}
      </div>
    </div>
  );
}

interface EmojiCellProps {
  name: string;
  isSelected: boolean;
  onSelect: (icon: CalloutIcon) => void;
}

function EmojiCell({ name, isSelected, onSelect }: EmojiCellProps) {
  const label = emojiLabel(name);
  return (
    <button
      type="button"
      className="emoji-picker__cell"
      title={label}
      aria-label={label}
      aria-pressed={isSelected}
      onClick={() => onSelect(name)}
    >
      <CalloutIconGlyph icon={name} size={20} />
    </button>
  );
}
