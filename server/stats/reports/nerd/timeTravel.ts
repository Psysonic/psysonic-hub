import type { StatsNerd, StatsNerdReports } from '../../../../shared/stats.ts';
import { dayNumber, type Query } from '../scope.ts';
import { type Collector, entryOf, monthOf, ranking, RANKS, yearOf } from './listens.ts';

/** Artists with fewer listens were a one-off. */
const LIFELINE_MIN_PLAYS = 5;

/** The most played artist of every month, the newest month first. */
export function artistOfMonth(): Collector<StatsNerdReports['artistOfMonth']> {
  const months = new Map<string, Map<string, { artist: string; plays: number }>>();
  return {
    add({ day, artistKey, artist }) {
      const month = entryOf(months, monthOf(day), () => new Map<string, { artist: string; plays: number }>());
      const own = entryOf(month, artistKey, () => ({ artist, plays: 0 }));
      own.artist = artist;
      own.plays++;
    },
    result: () =>
      [...months]
        .map(([month, artists]) => {
          const { artist, plays } = [...artists.values()].reduce((a, b) => (b.plays > a.plays ? b : a));
          return { artist, month, plays };
        })
        .reverse(),
  };
}

export function yearsByMonth({ ever, all, scope }: Query): StatsNerdReports['yearCompared'] {
  const year = Number(scope.today.slice(0, 4));
  const now = new Array<number>(12).fill(0);
  const before = new Array<number>(12).fill(0);
  for (const r of all<{ month: string; sec: number }>(
    `SELECT substr(day, 1, 7) AS month, sum(listened_sec) AS sec FROM ${ever} WHERE day >= '${year - 1}' GROUP BY 1`,
  )) {
    const target = r.month.startsWith(String(year)) ? now : before;
    target[Number(r.month.slice(5)) - 1] = r.sec;
  }
  return { year, now, before };
}

export function yearCompared({ ever, all, scope }: Query): StatsNerd['yearCompared'] {
  // Up to today's date in both years: the older one would otherwise have more days.
  const year = Number(scope.today.slice(0, 4));
  const previousYear = year - 1;
  const [sums] = all<{ now: number | null; before: number | null }>(
    `SELECT sum(CASE WHEN day BETWEEN '${year}-01-01' AND :today THEN listened_sec END) AS now,
       sum(CASE WHEN day BETWEEN '${previousYear}-01-01' AND '${previousYear}' || substr(:today, 5) THEN listened_sec END) AS before
     FROM ${ever}`,
  );
  return sums.now && sums.before ? { change: sums.now / sums.before - 1, previousYear } : undefined;
}

/** Who led at the end of each month. Within a month the first places may change by the hour, which says nothing. */
export function race(): Collector<StatsNerdReports['race']> {
  type Runner = { artist: string; plays: number };
  const runners = new Map<string, Runner>();
  const stints: { runner: Runner; stint: StatsNerdReports['race'][number] }[] = [];
  let leader: Runner | undefined;
  let month = '';
  const endMonth = () => {
    const last = stints.at(-1);
    if (!leader || last?.runner === leader) return;
    if (last) last.stint.to = month;
    stints.push({ runner: leader, stint: { artist: leader.artist, since: month } });
  };
  return {
    add({ day, artistKey, artist }) {
      if (monthOf(day) !== month) endMonth();
      month = monthOf(day);
      const runner = entryOf(runners, artistKey, () => ({ artist, plays: 0 }));
      runner.artist = artist;
      runner.plays++;
      if (!leader || runner.plays > leader.plays) leader = runner;
    },
    result() {
      endMonth();
      return stints.slice(-RANKS).map((s) => s.stint);
    },
  };
}

/** The longest times between the first and the last listen of an artist. */
export function lifeline(): Collector<StatsNerdReports['lifeline']> {
  const artists = new Map<string, StatsNerdReports['lifeline'][number] & { plays: number }>();
  return {
    add({ artistKey, artist, day }) {
      const own = entryOf(artists, artistKey, () => ({ artist, first: day, last: day, plays: 0 }));
      own.artist = artist;
      own.last = day;
      own.plays++;
    },
    result: () =>
      ranking(
        [...artists.values()]
          .filter((a) => a.plays >= LIFELINE_MIN_PLAYS && a.first !== a.last)
          .map(({ artist, first, last }) => ({ artist, first, last })),
        (l) => dayNumber(l.last) - dayNumber(l.first),
      ),
  };
}

/** The days with listens, oldest first, and how many each has. */
export function perDay(): Collector<Map<string, number>> {
  const days = new Map<string, number>();
  return {
    add: ({ day }) => void days.set(day, (days.get(day) ?? 0) + 1),
    result: () => days,
  };
}

export function daysPerYear(days: string[]): StatsNerdReports['days'] {
  if (!days.length) return [];
  const years = days.map(yearOf);
  return Array.from({ length: years.at(-1)! - years[0] + 1 }, (_, i) => {
    const year = years[0] + i;
    return { year, days: years.filter((y) => y === year).length };
  });
}

/** Artists heard in every year that has listens. Says something only from the second year on. */
export function everyYear(): Collector<StatsNerdReports['everyYear'] | undefined> {
  const years = new Set<number>();
  const artists = new Map<string, { artist: string; plays: number; years: Set<number> }>();
  return {
    add({ artistKey, artist, day }) {
      const own = entryOf(artists, artistKey, () => ({ artist, plays: 0, years: new Set<number>() }));
      own.artist = artist;
      own.plays++;
      own.years.add(yearOf(day));
      years.add(yearOf(day));
    },
    result: () =>
      years.size < 2
        ? undefined
        : [...artists.values()]
            .filter((a) => a.years.size === years.size)
            .map(({ artist, plays }) => ({ artist, plays }))
            .sort((a, b) => b.plays - a.plays),
  };
}
