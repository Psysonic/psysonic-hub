import type { StatsNerd, StatsNerdReports } from '../../../../shared/stats.ts';
import { dayNumber, type Query } from '../scope.ts';
import { groupBy, type Listen, monthOf, ranking, RANKS } from './listens.ts';

/** Artists with fewer listens were a one-off. */
const LIFELINE_MIN_PLAYS = 5;

/** The most played artist of every month, the newest month first. */
export const artistOfMonth = (listens: Listen[]): StatsNerdReports['artistOfMonth'] =>
  [...groupBy(listens, (l) => monthOf(l.day))]
    .map(([month, own]) => {
      const best = [...groupBy(own, (l) => l.artistKey).values()].reduce((a, b) => (b.length > a.length ? b : a));
      return { artist: best.at(-1)!.artist, month, plays: best.length };
    })
    .reverse();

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
export function race(listens: Listen[]): StatsNerdReports['race'] {
  const plays = new Map<string, number>();
  const stints: (StatsNerdReports['race'][number] & { key: string })[] = [];
  let leader: Listen | undefined;
  listens.forEach((l, i) => {
    const count = (plays.get(l.artistKey) ?? 0) + 1;
    plays.set(l.artistKey, count);
    if (!leader || l.artistKey === leader.artistKey || count > plays.get(leader.artistKey)!) leader = l;

    const month = monthOf(l.day);
    const next = listens[i + 1];
    if (next && monthOf(next.day) === month) return;
    const last = stints.at(-1);
    if (last?.key === leader.artistKey) return;
    if (last) last.to = month;
    stints.push({ key: leader.artistKey, artist: leader.artist, since: month });
  });
  return stints.slice(-RANKS).map(({ artist, since, to }) => ({ artist, since, to }));
}

/** The longest times between the first and the last listen of an artist. */
export const lifeline = (artists: Listen[][]): StatsNerdReports['lifeline'] =>
  ranking(
    artists,
    (own) => {
      const { artist, day: last } = own.at(-1)!;
      return own.length < LIFELINE_MIN_PLAYS || own[0].day === last ? undefined : { artist, first: own[0].day, last };
    },
    (l) => dayNumber(l.last) - dayNumber(l.first),
  );

export function daysPerYear(days: string[]): StatsNerdReports['days'] {
  const years = days.map((d) => Number(d.slice(0, 4)));
  return Array.from({ length: years.at(-1)! - years[0] + 1 }, (_, i) => {
    const year = years[0] + i;
    return { year, days: years.filter((y) => y === year).length };
  });
}

/** Artists heard in every year that has listens. Says something only from the second year on. */
export function everyYear(listens: Listen[], artists: Listen[][]): StatsNerdReports['everyYear'] | undefined {
  const yearsIn = (list: Listen[]) => new Set(list.map((l) => l.day.slice(0, 4))).size;
  const years = yearsIn(listens);
  if (years < 2) return undefined;
  return artists
    .filter((own) => own.length >= years && yearsIn(own) === years)
    .map((own) => ({ artist: own.at(-1)!.artist, plays: own.length }))
    .sort((a, b) => b.plays - a.plays);
}
