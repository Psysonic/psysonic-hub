import type { TFunction } from 'i18next';

import type { StatsNerd, StatsNerdReport } from '../../../../shared/stats.ts';
import type { useFormats } from '../../hooks/useFormats.ts';

export interface NerdTile {
  /** The report it opens; `stats.nerd.<report>` is its heading. */
  report: StatsNerdReport;
  value: string;
  note?: string;
  /** Small bars below, only their relation counts. */
  bars?: number[];
}
export interface NerdGroup {
  title: string;
  tiles: NerdTile[];
}

type Formats = ReturnType<typeof useFormats>;
type Tile = NerdTile | undefined;

const DAY_MS = 86_400_000;
const YEAR_DAYS = 365.25;

function yearComparedTile(found: NonNullable<StatsNerd['yearCompared']>, t: TFunction, f: Formats): NerdTile {
  // What is shown decides about more or less, so that "0 %" never claims one of them.
  const change = Math.round(found.change * 100);
  const direction = change > 0 ? 'more' : change < 0 ? 'less' : 'same';
  return {
    report: 'yearCompared',
    value: f.change(change / 100),
    note: t(`stats.nerd.yearCompared_${direction}Note`, { year: found.previousYear }),
  };
}

/** Full years, or the days when it is less than one. */
export function timeSpan(first: string, last: string, t: TFunction): string {
  const days = Math.round((Date.parse(last) - Date.parse(first)) / DAY_MS);
  const years = Math.floor(days / YEAR_DAYS);
  return years ? t('stats.years', { count: years }) : t('stats.days', { count: days });
}

function lifelineTile({ artist, first, last }: NonNullable<StatsNerd['lifeline']>, t: TFunction, f: Formats): NerdTile {
  return {
    report: 'lifeline',
    value: timeSpan(first, last, t),
    note: t('stats.nerd.lifelineNote', { artist, from: f.monthYear(first), to: f.monthYear(last) }),
  };
}

function timeTravel(n: StatsNerd, t: TFunction, f: Formats): Tile[] {
  const tracks = (count: number) => t('stats.tracks', { count, value: f.number(count) });

  return [
    n.artistOfMonth && {
      report: 'artistOfMonth',
      value: n.artistOfMonth.artist,
      note: `${f.monthYear(`${n.artistOfMonth.month}-15`)}, ${tracks(n.artistOfMonth.plays)}`,
    },
    n.yearCompared && yearComparedTile(n.yearCompared, t, f),
    n.race && {
      report: 'race',
      value: n.race.artist,
      note: t('stats.nerd.raceNote', { month: f.monthYear(`${n.race.since}-15`) }),
    },
    n.lifeline && lifelineTile(n.lifeline, t, f),
    n.days && {
      report: 'days',
      value: t('stats.days', { count: n.days.days }),
      note: t('stats.nerd.daysNote', { year: n.days.firstYear }),
    },
    n.everyYear && {
      report: 'everyYear',
      value: t('stats.artists', { count: n.everyYear.artists }),
      note: t('stats.nerd.everyYearNote'),
    },
  ];
}

function habits(n: StatsNerd, t: TFunction, f: Formats): Tile[] {
  return [
    n.binge && {
      report: 'binge',
      value: t('stats.nerd.bingeValue', {
        tracks: t('stats.tracks', { count: n.binge.plays, value: f.number(n.binge.plays) }),
      }),
      note: `${n.binge.artist}, ${f.monthYear(n.binge.lastDay)}`,
    },
    n.loop && {
      report: 'loop',
      value: t('stats.nerd.loopValue', { times: n.loop.times }),
      note: `${n.loop.title}, ${n.loop.artist}`,
    },
    n.comeback && {
      report: 'comeback',
      value: t('stats.nerd.comebackValue', { days: f.number(n.comeback.days) }),
      note: n.comeback.artist,
    },
    n.clock && {
      report: 'clock',
      value: `${f.weekdayName(n.clock.weekday)}, ${t('stats.hour', { hour: n.clock.hour })}`,
      note: t('stats.nerd.clockNote'),
      bars: n.clock.hours,
    },
    n.curiosity && {
      report: 'curiosity',
      value: t('stats.artists', { count: n.curiosity.artists }),
      note: t('stats.nerd.curiosityNote', { month: f.monthYear(`${n.curiosity.month}-15`) }),
      bars: n.curiosity.months.length > 1 ? n.curiosity.months : undefined,
    },
    n.skipped && {
      report: 'skipped',
      value: n.skipped.title,
      note: t('stats.nerd.skippedNote', n.skipped),
    },
  ];
}

function music(n: StatsNerd, t: TFunction, f: Formats): Tile[] {
  return [
    n.decade && {
      report: 'decade',
      value: t('stats.nerd.decadeValue', { decade: n.decade.decade }),
      note: t('stats.nerd.decadeNote', { share: f.percent(n.decade.share) }),
      bars: n.decade.decades.length > 1 ? n.decade.decades : undefined,
    },
    n.discoveryAge && {
      report: 'discoveryAge',
      value: t('stats.years', { count: n.discoveryAge.years }),
      note: t('stats.nerd.discoveryAgeNote'),
    },
    n.eddington
      ? {
          report: 'numbers',
          value: t('stats.nerd.numbersValue', { value: n.eddington }),
          note: t('stats.record.eddingtonNote', { count: n.eddington }),
        }
      : undefined,
  ];
}

/** The findings in words. One without enough listens is left out, and so is a group without any. */
export const nerdGroups = (n: StatsNerd, t: TFunction, f: Formats): NerdGroup[] =>
  [
    { title: 'stats.nerd.timeTravel', tiles: timeTravel(n, t, f) },
    { title: 'stats.nerd.habits', tiles: habits(n, t, f) },
    { title: 'stats.nerd.music', tiles: music(n, t, f) },
  ]
    .map((g) => ({ ...g, tiles: g.tiles.filter((tile) => tile !== undefined) }))
    .filter((g) => g.tiles.length);
