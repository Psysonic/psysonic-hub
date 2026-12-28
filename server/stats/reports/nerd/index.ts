// Single findings over all years, for those who want to know more, and the whole report behind each. A finding is
// taken from its report, so the two never disagree.
import type { StatsNerd, StatsNerdReport, StatsNerdReports } from '../../../../shared/stats.ts';
import type { StatsDb } from '../../database.ts';
import { eddington } from '../records.ts';
import { createQuery, type Query } from '../scope.ts';
import { binge, clock, comeback, curiosity, CURIOSITY_MONTHS, loop, skipped } from './habits.ts';
import { groupBy, listensOf } from './listens.ts';
import { decade, discoveryAge, discoveryAges } from './music.ts';
import { artistOfMonth, daysPerYear, everyYear, lifeline, race, yearCompared, yearsByMonth } from './timeTravel.ts';

const byArtist = (listens: ReturnType<typeof listensOf>) => [...groupBy(listens, (l) => l.artistKey).values()];
const byDay = (listens: ReturnType<typeof listensOf>) => groupBy(listens, (l) => l.day);
const queryFor = (db: StatsDb, device: string | undefined, now: Date) =>
  createQuery(db, { year: now.getFullYear(), device, today: now.toISOString().slice(0, 10) });
const most = <T>(items: T[], valueOf: (item: T) => number) =>
  items.length ? items.reduce((a, b) => (valueOf(b) > valueOf(a) ? b : a)) : undefined;

function busiestHour(week: number[][]): StatsNerd['clock'] {
  const cells = week.flatMap((hours, weekday) => hours.map((plays, hour) => ({ weekday, hour, plays })));
  const { weekday, hour } = most(cells, (c) => c.plays)!;
  return { weekday, hour, hours: week[weekday] };
}

function mostCurious(months: StatsNerdReports['curiosity']): StatsNerd['curiosity'] {
  const best = most(months, (m) => m.artists);
  return best && { ...best, months: months.slice(-CURIOSITY_MONTHS).map((m) => m.artists) };
}

function strongestDecade(decades: StatsNerdReports['decade']): StatsNerd['decade'] {
  const best = most(decades, (d) => d.plays);
  const plays = decades.map((d) => d.plays);
  return best && { decade: best.decade, share: best.plays / plays.reduce((a, b) => a + b), decades: plays };
}

export function nerd(db: StatsDb, device?: string, now = new Date()): StatsNerd {
  const q = queryFor(db, device, now);
  const listens = listensOf(q);
  if (!listens.length) return {};
  const artists = byArtist(listens);
  const days = byDay(listens);
  const leader = race(listens).at(-1)!;
  const [away] = comeback(artists);
  const ages = discoveryAges(q);
  const always = everyYear(listens, artists);
  return {
    artistOfMonth: artistOfMonth(listens)[0],
    yearCompared: yearCompared(q),
    race: { artist: leader.artist, since: leader.since },
    lifeline: lifeline(artists)[0],
    days: { days: days.size, firstYear: Number(listens[0].day.slice(0, 4)) },
    everyYear: always && { artists: always.length },
    binge: binge(artists)[0],
    loop: loop(listens)[0],
    comeback: away && { artist: away.artist, days: away.days },
    clock: busiestHour(clock(q)),
    curiosity: mostCurious(curiosity(listens)),
    skipped: skipped(q)[0],
    decade: strongestDecade(decade(q)),
    discoveryAge: ages.length ? { years: Math.round(ages.reduce((a, b) => a + b) / ages.length) } : undefined,
    eddington: eddington([...days.values()].map((d) => d.length)),
  };
}

function toNextEddington(perDay: number[]): StatsNerdReports['numbers'] {
  const next = eddington(perDay) + 1;
  return { next, days: perDay.filter((plays) => plays >= next).length };
}

const REPORTS: { [R in StatsNerdReport]: (q: Query) => StatsNerdReports[R] } = {
  artistOfMonth: (q) => artistOfMonth(listensOf(q)),
  yearCompared: yearsByMonth,
  race: (q) => race(listensOf(q)),
  lifeline: (q) => lifeline(byArtist(listensOf(q))),
  days: (q) => {
    const days = [...byDay(listensOf(q)).keys()];
    return days.length ? daysPerYear(days) : [];
  },
  everyYear: (q) => {
    const listens = listensOf(q);
    return everyYear(listens, byArtist(listens)) ?? [];
  },
  binge: (q) => binge(byArtist(listensOf(q))),
  loop: (q) => loop(listensOf(q)),
  comeback: (q) => comeback(byArtist(listensOf(q))),
  clock,
  curiosity: (q) => curiosity(listensOf(q)).slice(-CURIOSITY_MONTHS),
  skipped,
  decade,
  discoveryAge: (q) => discoveryAge(discoveryAges(q)),
  numbers: (q) => toNextEddington([...byDay(listensOf(q)).values()].map((d) => d.length)),
};

export const isNerdReport = (name: string): name is StatsNerdReport => Object.hasOwn(REPORTS, name);

export const nerdReport = <R extends StatsNerdReport>(db: StatsDb, name: R, device?: string, now = new Date()): StatsNerdReports[R] =>
  REPORTS[name](queryFor(db, device, now));
