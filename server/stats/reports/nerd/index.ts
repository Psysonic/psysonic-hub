// Single findings over all years, for those who want to know more, and the whole report behind each. A finding is
// taken from its report, so the two never disagree.
import type { StatsNerd, StatsNerdReport, StatsNerdReports } from '../../../../shared/stats.ts';
import type { StatsDb } from '../../database.ts';
import { eddington } from '../records.ts';
import { createQuery, type Query } from '../scope.ts';
import { binge, clock, comeback, curiosity, CURIOSITY_MONTHS, loop, skipped } from './habits.ts';
import { collect, type Collector, yearOf } from './listens.ts';
import { decade, discoveryAge, discoveryAges } from './music.ts';
import { artistOfMonth, daysPerYear, everyYear, lifeline, perDay, race, yearCompared, yearsByMonth } from './timeTravel.ts';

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

export async function nerd(db: StatsDb, device?: string, now = new Date()): Promise<StatsNerd> {
  const q = queryFor(db, device, now);
  const found = await collect(q, {
    artistOfMonth: artistOfMonth(), race: race(), lifeline: lifeline(), days: perDay(), everyYear: everyYear(), binge: binge(),
    loop: loop(), comeback: comeback(), clock: clock(), curiosity: curiosity(), decade: decade(), ages: discoveryAges(),
  });
  const { days, ages } = found;
  if (!days.size) return {};
  const [firstDay] = days.keys();
  const leader = found.race.at(-1)!;
  const [away] = found.comeback;
  return {
    artistOfMonth: found.artistOfMonth[0],
    yearCompared: yearCompared(q),
    race: { artist: leader.artist, since: leader.since },
    lifeline: found.lifeline[0],
    days: { days: days.size, firstYear: yearOf(firstDay) },
    everyYear: found.everyYear && { artists: found.everyYear.length },
    binge: found.binge[0],
    loop: found.loop[0],
    comeback: away && { artist: away.artist, days: away.days },
    clock: busiestHour(found.clock),
    curiosity: mostCurious(found.curiosity),
    skipped: skipped(q)[0],
    decade: strongestDecade(found.decade),
    discoveryAge: ages.length ? { years: Math.round(ages.reduce((a, b) => a + b) / ages.length) } : undefined,
    eddington: eddington([...days.values()]),
  };
}

function toNextEddington(plays: number[]): StatsNerdReports['numbers'] {
  const next = eddington(plays) + 1;
  return { next, days: plays.filter((n) => n >= next).length };
}

/** The result of a single collector. */
const only = async <T>(q: Query, collector: Collector<T>): Promise<T> => (await collect(q, { collector })).collector;

const REPORTS: { [R in StatsNerdReport]: (q: Query) => StatsNerdReports[R] | Promise<StatsNerdReports[R]> } = {
  artistOfMonth: (q) => only(q, artistOfMonth()),
  yearCompared: yearsByMonth,
  race: (q) => only(q, race()),
  lifeline: (q) => only(q, lifeline()),
  days: async (q) => daysPerYear([...(await only(q, perDay())).keys()]),
  everyYear: async (q) => (await only(q, everyYear())) ?? [],
  binge: (q) => only(q, binge()),
  loop: (q) => only(q, loop()),
  comeback: (q) => only(q, comeback()),
  clock: (q) => only(q, clock()),
  curiosity: async (q) => (await only(q, curiosity())).slice(-CURIOSITY_MONTHS),
  skipped,
  decade: (q) => only(q, decade()),
  discoveryAge: async (q) => discoveryAge(await only(q, discoveryAges())),
  numbers: async (q) => toNextEddington([...(await only(q, perDay())).values()]),
};

export const isNerdReport = (name: string): name is StatsNerdReport => Object.hasOwn(REPORTS, name);

export const nerdReport = async <R extends StatsNerdReport>(
  db: StatsDb, name: R, device?: string, now = new Date(),
): Promise<StatsNerdReports[R]> => REPORTS[name](queryFor(db, device, now));
