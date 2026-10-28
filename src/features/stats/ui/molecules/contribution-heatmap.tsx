import { useId, useMemo, useRef, useState } from 'react';
import type {
  CSSProperties,
  FocusEvent,
  KeyboardEvent,
  PointerEvent as ReactPointerEvent
} from 'react';
import { DAYS_PER_WEEK } from '../../model/calendar-day';
import {
  createCalendarDayFormatter,
  formatMonth,
  formatWeekday
} from '../../model/calendar-format';
import { CONTRIBUTION_LEVEL_COUNT } from '../../model/contribution-calendar';
import type {
  CalendarCell,
  ContributionCalendar
} from '../../model/contribution-calendar';
import { statsMessages } from '../../messages';
import './contribution-heatmap.css';

export interface ContributionHeatmapProps {
  calendar: ContributionCalendar;
}

interface TooltipState {
  text: string;
  left: number;
  top: number;
  isBelow: boolean;
}

/** Rows with a visible weekday label (Mon, Wed, Fri), as in GitHub. */
const LABELLED_WEEKDAYS = new Set([0, 2, 4]);
/** Keeps the centred tooltip inside the panel at the first/last weeks. */
const TOOLTIP_EDGE_INSET = 72;
/** Top rows show the tooltip below the cell so it never covers the months. */
const TOOLTIP_BELOW_ROWS = 2;
const LEVELS = Array.from({ length: CONTRIBUTION_LEVEL_COUNT }, (_, i) => i);
const messages = statsMessages.heatmap;

function dayFromTarget(target: EventTarget | null): number | null {
  if (!(target instanceof Element)) {
    return null;
  }
  const raw = target.closest<HTMLElement>('[data-day]')?.dataset.day;
  return raw === undefined ? null : Number(raw);
}

/**
 * GitHub-style calendar of notes created per day. Weeks are columns
 * (Monday-first rows); every row and the month row share one fluid grid
 * template, so cells fill the available width and month labels line up with
 * their week. One tooltip; an ARIA grid with a roving tab stop.
 */
export function ContributionHeatmap({ calendar }: ContributionHeatmapProps) {
  const { weeks, firstDayIndex, todayIndex } = calendar;
  const [activeDay, setActiveDay] = useState(todayIndex);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const cellRefs = useRef(new Map<number, HTMLSpanElement>());
  const captionId = useId();
  const hintId = useId();

  const formatDay = useMemo(() => createCalendarDayFormatter(), []);
  const cellsByDay = useMemo(() => {
    const map = new Map<number, CalendarCell>();
    for (const week of weeks) {
      for (const cell of week) {
        if (cell.isInRange) {
          map.set(cell.dayIndex, cell);
        }
      }
    }
    return map;
  }, [weeks]);
  const focusDay = cellsByDay.has(activeDay) ? activeDay : todayIndex;
  const gridStyle = { '--heatmap-weeks': weeks.length } as CSSProperties;

  function cellLabel(cell: CalendarCell): string {
    return messages.cell(cell.count, formatDay(cell.dayIndex));
  }

  function showTooltip(dayIndex: number) {
    const cell = cellsByDay.get(dayIndex);
    const element = cellRefs.current.get(dayIndex);
    const root = rootRef.current;
    if (!cell || !element || !root) {
      setTooltip(null);
      return;
    }
    const weekday = (dayIndex - weeks[0][0].dayIndex) % DAYS_PER_WEEK;
    const isBelow = weekday < TOOLTIP_BELOW_ROWS;
    const cellRect = element.getBoundingClientRect();
    const rootRect = root.getBoundingClientRect();
    setTooltip({
      text: cellLabel(cell),
      left: Math.min(
        Math.max(
          cellRect.left - rootRect.left + cellRect.width / 2,
          TOOLTIP_EDGE_INSET
        ),
        rootRect.width - TOOLTIP_EDGE_INSET
      ),
      top: (isBelow ? cellRect.bottom : cellRect.top) - rootRect.top,
      isBelow
    });
  }

  function handlePointerOver(event: ReactPointerEvent<HTMLDivElement>) {
    const day = dayFromTarget(event.target);
    if (day !== null) {
      showTooltip(day);
    }
  }

  function handleFocus(event: FocusEvent<HTMLDivElement>) {
    const day = dayFromTarget(event.target);
    if (day !== null) {
      setActiveDay(day);
      showTooltip(day);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const steps: Record<string, number> = {
      ArrowUp: -1,
      ArrowDown: 1,
      ArrowLeft: -DAYS_PER_WEEK,
      ArrowRight: DAYS_PER_WEEK
    };
    let next: number | null = null;
    if (event.key in steps) {
      next = focusDay + steps[event.key];
    } else if (event.key === 'Home') {
      next = firstDayIndex;
    } else if (event.key === 'End') {
      next = todayIndex;
    }
    if (next === null) {
      return;
    }
    event.preventDefault();
    const target = Math.min(todayIndex, Math.max(firstDayIndex, next));
    setActiveDay(target);
    cellRefs.current.get(target)?.focus();
  }

  return (
    <div className="heatmap" ref={rootRef} style={gridStyle}>
      <p className="heatmap__hint" id={hintId}>
        {messages.keyboardHint}
      </p>
      <div className="heatmap__track heatmap__months" aria-hidden="true">
        {calendar.monthLabels.map(label => (
          <span
            key={label.column}
            className="heatmap__month"
            style={{ gridColumnStart: label.column + 2 }}
          >
            {formatMonth(label.month)}
          </span>
        ))}
      </div>
      <div
        className="heatmap__grid"
        role="grid"
        aria-label={messages.label}
        aria-describedby={`${captionId} ${hintId}`}
        onPointerOver={handlePointerOver}
        onPointerLeave={() => setTooltip(null)}
        onFocus={handleFocus}
        onBlur={() => setTooltip(null)}
        onKeyDown={handleKeyDown}
      >
        {Array.from({ length: DAYS_PER_WEEK }, (_, weekday) => (
          <div className="heatmap__track" role="row" key={weekday}>
            <span
              className="heatmap__weekday"
              role="rowheader"
              aria-label={formatWeekday(weekday, 'long')}
            >
              {LABELLED_WEEKDAYS.has(weekday)
                ? formatWeekday(weekday, 'short')
                : null}
            </span>
            {weeks.map(week => {
              const cell = week[weekday];
              if (!cell.isInRange) {
                return (
                  <span
                    key={cell.dayIndex}
                    className="heatmap__cell heatmap__cell--void"
                    aria-hidden="true"
                  />
                );
              }
              return (
                <span
                  key={cell.dayIndex}
                  ref={element => {
                    if (element) {
                      cellRefs.current.set(cell.dayIndex, element);
                    } else {
                      cellRefs.current.delete(cell.dayIndex);
                    }
                  }}
                  className={`heatmap__cell heatmap__cell--level-${cell.level}`}
                  role="gridcell"
                  tabIndex={cell.dayIndex === focusDay ? 0 : -1}
                  aria-label={cellLabel(cell)}
                  aria-current={
                    cell.dayIndex === todayIndex ? 'date' : undefined
                  }
                  data-day={cell.dayIndex}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="heatmap__footer">
        <span className="heatmap__caption" id={captionId}>
          {messages.caption(calendar.total)}
        </span>
        <span className="heatmap__legend" aria-hidden="true">
          <span>{messages.less}</span>
          {LEVELS.map(level => (
            <span
              key={level}
              className={`heatmap__swatch heatmap__cell--level-${level}`}
            />
          ))}
          <span>{messages.more}</span>
        </span>
      </div>
      {tooltip ? (
        <div
          className={
            tooltip.isBelow
              ? 'heatmap__tooltip heatmap__tooltip--below'
              : 'heatmap__tooltip'
          }
          aria-hidden="true"
          style={{ left: tooltip.left, top: tooltip.top }}
        >
          {tooltip.text}
        </div>
      ) : null}
    </div>
  );
}
