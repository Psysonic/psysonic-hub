import { type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { StatsOverview } from '../../../../shared/stats.ts';
import { useFormats } from '../../hooks/useFormats.ts';
import { dayStrength, yearDays } from '../../utils/calendar.ts';

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

const localToday = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

/** Every day of the year as a square, stronger the more was heard. */
export function CalendarCard({ year, calendar }: Pick<StatsOverview, 'year' | 'calendar'>) {
  const { t } = useTranslation();
  const f = useFormats();
  const scroller = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const { days, blanks } = useMemo(() => yearDays(year, calendar, localToday()), [year, calendar]);
  const max = Math.max(0, ...calendar.map((d) => d.plays));
  const shown = days.find((d) => d.day === picked);

  // Where the year does not fit (phones), start at the newest days with music.
  const lastIndex = days.findLastIndex((d) => d.plays > 0);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = (lastIndex / days.length) * el.scrollWidth - el.clientWidth * 0.8;
  }, [lastIndex, days.length]);

  const pick = (e: PointerEvent) => {
    const day = e.target instanceof HTMLElement ? e.target.dataset.day : undefined;
    if (day) setPicked(day);
  };

  return (
    <section className="card stats-w12">
      <h2>{t('stats.yourYear')}</h2>
      <div className="stats-scroll" ref={scroller}>
        <div className="stats-months" aria-hidden="true">
          {MONTHS.map((m) => (
            <span key={m}>{f.monthShort(m)}</span>
          ))}
        </div>
        <div
          className="stats-calendar"
          role="img"
          aria-label={t('stats.calendarLabel', { year, count: calendar.length })}
          onPointerOver={pick}
          onPointerDown={pick}
        >
          {Array.from({ length: blanks }, (_, i) => (
            <i key={i} className="blank" />
          ))}
          {days.map((d) => (
            <i
              key={d.day}
              data-day={d.future ? undefined : d.day}
              className={d.future ? 'blank' : undefined}
              style={
                d.plays
                  ? {
                      background: `color-mix(in oklab, var(--accent) ${dayStrength(d.plays, max)}%, var(--bg-card))`,
                    }
                  : undefined
              }
            />
          ))}
        </div>
      </div>
      <p className="stats-caption">
        {shown
          ? `${f.day(shown.day)}: ${t('stats.tracks', { count: shown.plays, value: f.number(shown.plays) })}`
          : t('stats.calendarHint')}
      </p>
    </section>
  );
}
