import { useRef, useState } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import { NoteIconGlyph } from '../atoms/note-icon-glyph';
import {
  DEFAULT_NOTE_ICON_ID,
  NOTE_ICON_CATEGORIES,
  NOTE_ICON_COLORS,
  filterNoteIcons,
  noteIconLabel,
  pickRandomNoteIcon,
  readRecentNoteIcons,
  rememberNoteIcon,
  resolveNoteIconColor
} from '../../model/note-icon';
import type { NoteIconColor } from '../../model/note-icon';
import './note-icon-picker.css';

const ALL_CATEGORY = 'all';

export interface NoteIconPickerLabels {
  searchLabel: string;
  searchPlaceholder: string;
  allCategories: string;
  categoryGroupLabel: string;
  colorGroupLabel: string;
  randomAction: string;
  resetAction: string;
  recentsHeading: string;
  noResults: string;
  categoryNames: Record<string, string>;
  colorNames: Record<NoteIconColor, string>;
}

export interface NoteIconPickerProps {
  selectedIcon: string | null;
  selectedColor: string | null;
  labels: NoteIconPickerLabels;
  /** Called when the user picks an icon, switches color, randomizes, or resets. */
  onChange: (
    icon: string | null,
    iconColor: NoteIconColor | null,
    options?: { close?: boolean }
  ) => void;
}

/**
 * Interactive Phosphor Duotone note icon picker: live search filter, category
 * tabs, color tint swatches, recents, randomize, and reset to default.
 *
 * Lives inside a popover panel owned by the caller, so it owns no positioning.
 */
export function NoteIconPicker({
  selectedIcon,
  selectedColor,
  labels,
  onChange
}: NoteIconPickerProps) {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>(ALL_CATEGORY);
  const [activeColor, setActiveColor] = useState<NoteIconColor>(() =>
    resolveNoteIconColor(selectedColor)
  );
  const [recents, setRecents] = useState(readRecentNoteIcons);
  const scrollRef = useRef<HTMLDivElement>(null);

  const trimmedQuery = query.trim();
  const isSearching = trimmedQuery !== '';
  const categoryFilter =
    activeCategory === ALL_CATEGORY ? null : activeCategory;
  const entries = filterNoteIcons(trimmedQuery, categoryFilter);

  function handleSelectCategory(next: string) {
    setActiveCategory(next);
    scrollRef.current?.scrollTo({ top: 0 });
  }

  function handleSelectColor(color: NoteIconColor) {
    setActiveColor(color);
    onChange(selectedIcon ?? DEFAULT_NOTE_ICON_ID, color, { close: false });
  }

  function handleSelectIcon(iconId: string) {
    setRecents(rememberNoteIcon(iconId));
    onChange(iconId, activeColor, { close: true });
  }

  function handleRandom() {
    const next = pickRandomNoteIcon(selectedIcon);
    setActiveColor(next.iconColor);
    setRecents(rememberNoteIcon(next.icon));
    onChange(next.icon, next.iconColor, { close: false });
  }

  function handleReset() {
    setActiveColor('default');
    onChange(null, null, { close: true });
  }

  const showRecents =
    !isSearching && activeCategory === ALL_CATEGORY && recents.length > 0;

  return (
    <div className="note-icon-picker">
      <div className="note-icon-picker__toolbar">
        <input
          className="note-icon-picker__search"
          type="search"
          value={query}
          aria-label={labels.searchLabel}
          placeholder={labels.searchPlaceholder}
          onChange={event => {
            setQuery(event.target.value);
            scrollRef.current?.scrollTo({ top: 0 });
          }}
        />
        <button
          type="button"
          className="note-icon-picker__action"
          title={labels.randomAction}
          aria-label={labels.randomAction}
          onClick={handleRandom}
        >
          <Icon name="sparkles" size={14} />
        </button>
        <button
          type="button"
          className="note-icon-picker__action"
          title={labels.resetAction}
          aria-label={labels.resetAction}
          onClick={handleReset}
        >
          <Icon name="clear" size={14} />
        </button>
      </div>

      <div
        className="note-icon-picker__colors"
        role="group"
        aria-label={labels.colorGroupLabel}
      >
        {NOTE_ICON_COLORS.map(color => (
          <button
            key={color}
            type="button"
            className="note-icon-picker__swatch"
            data-swatch-color={color}
            title={labels.colorNames[color]}
            aria-label={labels.colorNames[color]}
            aria-pressed={activeColor === color}
            onClick={() => handleSelectColor(color)}
          />
        ))}
      </div>

      <div
        className="note-icon-picker__tabs"
        role="group"
        aria-label={labels.categoryGroupLabel}
      >
        <button
          type="button"
          className={
            activeCategory === ALL_CATEGORY
              ? 'note-icon-picker__tab note-icon-picker__tab--active'
              : 'note-icon-picker__tab'
          }
          aria-pressed={activeCategory === ALL_CATEGORY}
          onClick={() => handleSelectCategory(ALL_CATEGORY)}
        >
          {labels.allCategories}
        </button>
        {NOTE_ICON_CATEGORIES.map(category => (
          <button
            key={category.id}
            type="button"
            className={
              activeCategory === category.id
                ? 'note-icon-picker__tab note-icon-picker__tab--active'
                : 'note-icon-picker__tab'
            }
            aria-pressed={activeCategory === category.id}
            onClick={() => handleSelectCategory(category.id)}
          >
            {labels.categoryNames[category.id] ?? category.id}
          </button>
        ))}
      </div>

      <div ref={scrollRef} className="note-icon-picker__scroll">
        {showRecents ? (
          <section className="note-icon-picker__section">
            <h3 className="note-icon-picker__heading">
              {labels.recentsHeading}
            </h3>
            <div className="note-icon-picker__grid">
              {recents.map(iconId => (
                <NoteIconCell
                  key={`recent-${iconId}`}
                  iconId={iconId}
                  color={activeColor}
                  isSelected={selectedIcon === iconId}
                  onSelect={handleSelectIcon}
                />
              ))}
            </div>
          </section>
        ) : null}

        <div className="note-icon-picker__grid">
          {entries.map(entry => (
            <NoteIconCell
              key={entry.id}
              iconId={entry.id}
              color={activeColor}
              isSelected={selectedIcon === entry.id}
              onSelect={handleSelectIcon}
            />
          ))}
        </div>

        {entries.length === 0 ? (
          <p className="note-icon-picker__empty">{labels.noResults}</p>
        ) : null}
      </div>
    </div>
  );
}

interface NoteIconCellProps {
  iconId: string;
  color: NoteIconColor;
  isSelected: boolean;
  onSelect: (iconId: string) => void;
}

function NoteIconCell({
  iconId,
  color,
  isSelected,
  onSelect
}: NoteIconCellProps) {
  const label = noteIconLabel(iconId);
  return (
    <button
      type="button"
      className="note-icon-picker__cell"
      title={label}
      aria-label={label}
      aria-pressed={isSelected}
      onClick={() => onSelect(iconId)}
    >
      <NoteIconGlyph icon={iconId} color={color} size={20} />
    </button>
  );
}
