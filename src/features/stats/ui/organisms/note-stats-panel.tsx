import { useMemo } from 'react';
import { useNoteStats } from '../../hooks/use-note-stats';
import { dayIndexFromMs } from '../../model/calendar-day';
import { createCalendarDayFormatter } from '../../model/calendar-format';
import { buildContributionCalendar } from '../../model/contribution-calendar';
import {
  countsByDayIndex,
  summarizeNoteStats
} from '../../model/note-stats-summary';
import { statsMessages } from '../../messages';
import { ContributionHeatmap } from '../molecules/contribution-heatmap';
import './note-stats-panel.css';

export interface NoteStatsPanelProps {
  /** Bumped whenever notes or groups may have changed. */
  revision: number;
}

const format = (value: number) => value.toLocaleString();

/** Settings → Stats: headline total, secondary facts and the year heatmap. */
export function NoteStatsPanel({ revision }: NoteStatsPanelProps) {
  const { stats, status, offsetMinutes, requestedAtMs } =
    useNoteStats(revision);

  const view = useMemo(() => {
    if (!stats) {
      return null;
    }
    const todayIndex = dayIndexFromMs(requestedAtMs, offsetMinutes);
    const counts = countsByDayIndex(stats.dailyCounts);
    return {
      calendar: buildContributionCalendar(counts, todayIndex),
      summary: summarizeNoteStats(stats, counts, todayIndex)
    };
  }, [stats, offsetMinutes, requestedAtMs]);
  const formatDay = useMemo(() => createCalendarDayFormatter(), []);

  if (!view) {
    return (
      <p className="note-stats__status" role="status">
        {status === 'error' ? statsMessages.loadFailed : statsMessages.loading}
      </p>
    );
  }

  const { summary, calendar } = view;
  const { facts } = statsMessages;
  const factItems = [
    {
      label: facts.currentStreak,
      value: summary.currentStreak,
      unit: facts.days(summary.currentStreak)
    },
    {
      label: facts.longestStreak,
      value: summary.longestStreak,
      unit: facts.days(summary.longestStreak)
    },
    { label: facts.groups, value: summary.totalGroups, unit: null },
    { label: facts.links, value: summary.totalLinks, unit: null }
  ];
  const lede = [statsMessages.lastYear(summary.notesLastYear)];
  if (calendar.busiestDayIndex !== null) {
    lede.push(
      statsMessages.busiestDay(
        formatDay(calendar.busiestDayIndex),
        calendar.maxCount
      )
    );
  }

  return (
    <div className="note-stats">
      <header className="note-stats__headline">
        <p className="note-stats__total">
          <span className="note-stats__number">
            {format(summary.totalNotes)}
          </span>
          <span className="note-stats__number-label">
            {statsMessages.totalLabel(summary.totalNotes)}
          </span>
        </p>
        <p className="note-stats__lede">{lede.join(' · ')}</p>
      </header>

      <dl className="note-stats__facts" aria-label={facts.label}>
        {factItems.map(item => (
          <div className="note-stats__fact" key={item.label}>
            <dt>{item.label}</dt>
            <dd>
              {format(item.value)}
              {item.unit ? (
                <span className="note-stats__unit">{item.unit}</span>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>

      <section className="note-stats__activity">
        <h3 className="note-stats__section-title">
          {statsMessages.heatmap.title}
        </h3>
        <ContributionHeatmap calendar={calendar} />
      </section>
    </div>
  );
}
