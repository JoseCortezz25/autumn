import { useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { MeetingTabButton } from '../atoms/meeting-tab-button';
import './meeting-tabs.css';

export interface MeetingTabsOption<TValue extends string> {
  value: TValue;
  label: string;
}

export interface MeetingTabsProps<TValue extends string> {
  options: ReadonlyArray<MeetingTabsOption<TValue>>;
  value: TValue;
  ariaLabel: string;
  /** Id of a tab (`aria-labelledby` of its panel). */
  tabIdOf: (value: TValue) => string;
  /** Id of the panel a tab shows (`aria-controls`). */
  panelIdOf: (value: TValue) => string;
  onChange: (value: TValue) => void;
}

/**
 * Understated text tabs with a roving tab stop (arrows, Home and End move
 * and select) and one underline that slides under the selected tab. The
 * underline is placed with a transform from the tab's measured box, so the
 * slide never lays out the page. Pure props.
 */
export function MeetingTabs<TValue extends string>({
  options,
  value,
  ariaLabel,
  tabIdOf,
  panelIdOf,
  onChange
}: MeetingTabsProps<TValue>) {
  const listRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const list = listRef.current;
    const indicator = indicatorRef.current;
    if (list === null || indicator === null) {
      return;
    }
    function place() {
      const selected = list?.querySelector<HTMLElement>(
        '[role="tab"][aria-selected="true"]'
      );
      if (!selected || indicator === null) {
        return;
      }
      indicator.style.transform = `translateX(${selected.offsetLeft}px) scaleX(${selected.offsetWidth})`;
    }
    place();
    // A tab changes width when its font loads or its label changes, which
    // need not resize the list; the list moves the tabs when it resizes.
    const observer = new ResizeObserver(place);
    observer.observe(list);
    list.querySelectorAll('[role="tab"]').forEach(tab => observer.observe(tab));
    return () => observer.disconnect();
  }, [value, options]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const count = options.length;
    const index = options.findIndex(option => option.value === value);
    let next: number;
    switch (event.key) {
      case 'ArrowRight':
        next = (index + 1) % count;
        break;
      case 'ArrowLeft':
        next = (index - 1 + count) % count;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = count - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    onChange(options[next].value);
    const tabs =
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    tabs[next]?.focus();
  }

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={ariaLabel}
      className="meeting-tabs"
      onKeyDown={handleKeyDown}
    >
      {options.map(option => {
        const isSelected = option.value === value;
        return (
          <MeetingTabButton
            key={option.value}
            id={tabIdOf(option.value)}
            controls={panelIdOf(option.value)}
            label={option.label}
            isSelected={isSelected}
            tabIndex={isSelected ? 0 : -1}
            onSelect={() => onChange(option.value)}
          />
        );
      })}
      <span
        ref={indicatorRef}
        className="meeting-tabs__indicator"
        aria-hidden="true"
      />
    </div>
  );
}
