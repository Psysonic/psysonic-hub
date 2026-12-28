import type { StatsNerdReports } from '../../../../shared/stats.ts';
import { dayNumber, type Query } from '../scope.ts';
import { type Collector, entryOf, monthOf, ranking, RANKS } from './listens.ts';

const BINGE_DAYS = 7;
const LOOP_MIN_TIMES = 3;
const COMEBACK_MIN_PLAYS = 5;
const COMEBACK_MIN_DAYS = 14;
const CURIOSITY_LISTENS = 100;
export const CURIOSITY_MONTHS = 12;
const SKIPPED_MIN_PLAYS = 5;
const SKIPPED_MIN_TIMES = 3;

/** The most listens of an artist within seven days. */
export function binge(): Collector<StatsNerdReports['binge']> {
  const artists = new Map<string, { days: number[]; best: StatsNerdReports['binge'][number] }>();
  return {
    add({ artistKey, artist, day }) {
      const own = entryOf(artists, artistKey, () => ({ days: [], best: { artist, plays: 0, lastDay: '' } }));
      const today = dayNumber(day);
      own.days.push(today);
      const from = own.days.findIndex((d) => today - d < BINGE_DAYS);
      if (from > 0) own.days.splice(0, from);
      if (own.days.length > own.best.plays) own.best = { artist, plays: own.days.length, lastDay: day };
    },
    result: () => ranking([...artists.values()].map((a) => a.best), (b) => b.plays),
  };
}

/** The same track again and again, with nothing else in between. */
export function loop(): Collector<StatsNerdReports['loop']> {
  const best = new Map<string, StatsNerdReports['loop'][number]>();
  let previous = '';
  let times = 0;
  return {
    add({ trackKey, title, artist }) {
      times = trackKey === previous ? times + 1 : 1;
      previous = trackKey;
      if (times >= LOOP_MIN_TIMES && times > (best.get(trackKey)?.times ?? 0)) best.set(trackKey, { title, artist, times });
    },
    result: () => ranking([...best.values()], (l) => l.times),
  };
}

/** The longest time an artist was away before coming back. */
export function comeback(): Collector<StatsNerdReports['comeback']> {
  type Own = { plays: number; lastDay: string; best?: StatsNerdReports['comeback'][number] };
  const artists = new Map<string, Own>();
  return {
    add({ artistKey, artist, day }) {
      const own = entryOf(artists, artistKey, (): Own => ({ plays: 0, lastDay: day }));
      own.plays++;
      if (own.lastDay === day) return;
      const days = dayNumber(day) - dayNumber(own.lastDay);
      own.lastDay = day;
      if (days >= COMEBACK_MIN_DAYS && days > (own.best?.days ?? 0)) own.best = { artist, days, back: day };
    },
    result: () =>
      ranking([...artists.values()].flatMap((a) => (a.best && a.plays >= COMEBACK_MIN_PLAYS ? [a.best] : [])), (c) => c.days),
  };
}

/** Listens per weekday (0 = Sunday) and hour. */
export function clock(): Collector<StatsNerdReports['clock']> {
  const week = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  return {
    add: ({ day, hour }) => void week[new Date(day).getUTCDay()][hour]++,
    result: () => week,
  };
}

/** Different artists per 100 listens, averaged over the month's full hundreds, so that busy months do not lose out. Every month, oldest first. */
export function curiosity(): Collector<StatsNerdReports['curiosity']> {
  const months = new Map<string, { listens: number; current: Set<string>; artists: number }>();
  return {
    add({ day, artistKey }) {
      const own = entryOf(months, monthOf(day), () => ({ listens: 0, current: new Set<string>(), artists: 0 }));
      own.current.add(artistKey);
      if (++own.listens % CURIOSITY_LISTENS) return;
      own.artists += own.current.size;
      own.current.clear();
    },
    result: () =>
      [...months].flatMap(([month, { listens, artists }]) => {
        const hundreds = Math.floor(listens / CURIOSITY_LISTENS);
        return hundreds ? [{ month, artists: Math.round(artists / hundreds) }] : [];
      }),
  };
}

/** The tracks most often left before its half. An imported listen does not know how long the track ran. */
export const skipped = ({ ever, all }: Query): StatsNerdReports['skipped'] =>
  all<StatsNerdReports['skipped'][number] & { newest: number }>(
    `SELECT title, artist, sum(listened_sec * 2 < duration_sec) AS skipped, count(*) AS plays, max(started_at) AS newest
     FROM ${ever} WHERE source = 'psysonic' AND duration_sec IS NOT NULL GROUP BY track_key
     HAVING plays >= ${SKIPPED_MIN_PLAYS} AND skipped >= ${SKIPPED_MIN_TIMES}
     ORDER BY 1.0 * skipped / plays DESC, skipped DESC, newest DESC LIMIT ${RANKS}`,
  ).map(({ title, artist, skipped, plays }) => ({ title, artist, skipped, plays }));
