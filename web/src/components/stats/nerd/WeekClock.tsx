import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';

import { useFormats } from '../../../hooks/useFormats.ts';
import { dayStrength } from '../../../utils/calendar.ts';

/** Weeks start on Monday; 0 = Sunday in the data. */
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];
const LABELED_HOURS = 6;

/** Every hour of the week as a square, stronger the more was heard. */
export function WeekClock({ week }: { week: number[][] }) {
  const { t } = useTranslation();
  const f = useFormats();
  const max = Math.max(...week.flat());

  return (
    <div className="stats-week">
      {WEEKDAYS.map((weekday) => (
        <Fragment key={weekday}>
          <span>{f.weekdayShort(weekday)}</span>
          {week[weekday].map((plays, hour) => (
            <i
              key={hour}
              title={`${f.weekdayName(weekday)}, ${t('stats.hour', { hour })}: ${t('stats.tracks', { count: plays, value: f.number(plays) })}`}
              style={
                plays
                  ? { background: `color-mix(in oklab, var(--accent) ${dayStrength(plays, max)}%, var(--bg-card))` }
                  : undefined
              }
            />
          ))}
        </Fragment>
      ))}
      <span />
      {week[0].map((_, hour) => (
        <small key={hour} aria-hidden="true">
          {hour % LABELED_HOURS ? '' : hour}
        </small>
      ))}
    </div>
  );
}
