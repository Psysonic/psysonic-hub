import type { StatsNerdReports } from '../../../../shared/stats.ts';
import { dayNumber, type Query } from '../scope.ts';
import { groupBy, type Listen, monthOf, ranking, RANKS } from './listens.ts';

const BINGE_DAYS = 7;
const LOOP_MIN_TIMES = 3;
const COMEBACK_MIN_PLAYS = 5;
const COMEBACK_MIN_DAYS = 14;
const CURIOSITY_LISTENS = 100;
export const CURIOSITY_MONTHS = 12;
const SKIPPED_MIN_PLAYS = 5;
const SKIPPED_MIN_TIMES = 3;

/** The most listens of an artist within seven days. */
export const binge = (artists: Listen[][]): StatsNerdReports['binge'] =>
  ranking(
    artists,
    (own) => {
      const days = own.map((l) => dayNumber(l.day));
      let best = { artist: own[0].artist, plays: 0, lastDay: '' };
      let from = 0;
      own.forEach((l, i) => {
        while (days[i] - days[from] >= BINGE_DAYS) from++;
        const plays = i - from + 1;
        if (plays > best.plays) best = { artist: l.artist, plays, lastDay: l.day };
      });
      return best;
    },
    (b) => b.plays,
  );

/** The same track again and again, with nothing else in between. */
export function loop(listens: Listen[]): StatsNerdReports['loop'] {
  const best = new Map<string, StatsNerdReports['loop'][number]>();
  let times = 0;
  listens.forEach((l, i) => {
    times = l.trackKey === listens[i - 1]?.trackKey ? times + 1 : 1;
    if (times >= LOOP_MIN_TIMES && times > (best.get(l.trackKey)?.times ?? 0)) {
      best.set(l.trackKey, { title: l.title, artist: l.artist, times });
    }
  });
  return [...best.values()].sort((a, b) => b.times - a.times).slice(0, RANKS);
}

/** The longest time an artist was away before coming back. */
export const comeback = (artists: Listen[][]): StatsNerdReports['comeback'] =>
  ranking(
    artists,
    (own) => {
      if (own.length < COMEBACK_MIN_PLAYS) return undefined;
      let best: StatsNerdReports['comeback'][number] | undefined;
      for (let i = 1; i < own.length; i++) {
        if (own[i].day === own[i - 1].day) continue;
        const days = dayNumber(own[i].day) - dayNumber(own[i - 1].day);
        if (days >= COMEBACK_MIN_DAYS && days > (best?.days ?? 0)) best = { artist: own[i].artist, days, back: own[i].day };
      }
      return best;
    },
    (c) => c.days,
  );

export function clock({ ever, all }: Query): StatsNerdReports['clock'] {
  const week = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  for (const r of all<{ weekday: number; hour: number; plays: number }>(
    `SELECT CAST(strftime('%w', day) AS INTEGER) AS weekday, hour, count(*) AS plays FROM ${ever} GROUP BY weekday, hour`,
  )) week[r.weekday][r.hour] = r.plays;
  return week;
}

/** Different artists per 100 listens, averaged over the month's full hundreds, so that busy months do not lose out. Every month, oldest first. */
export function curiosity(listens: Listen[]): StatsNerdReports['curiosity'] {
  const months: { month: string; artists: number }[] = [];
  for (const [month, own] of groupBy(listens, (l) => monthOf(l.day))) {
    const hundreds = Math.floor(own.length / CURIOSITY_LISTENS);
    if (!hundreds) continue;
    let artists = 0;
    for (let i = 0; i < hundreds; i++) {
      artists += new Set(own.slice(i * CURIOSITY_LISTENS, (i + 1) * CURIOSITY_LISTENS).map((l) => l.artistKey)).size;
    }
    months.push({ month, artists: Math.round(artists / hundreds) });
  }
  return months;
}

/** The tracks most often left before its half. An imported listen does not know how long the track ran. */
export const skipped = ({ ever, all }: Query): StatsNerdReports['skipped'] =>
  all<StatsNerdReports['skipped'][number] & { newest: number }>(
    `SELECT title, artist, sum(listened_sec * 2 < duration_sec) AS skipped, count(*) AS plays, max(started_at) AS newest
     FROM ${ever} WHERE source = 'psysonic' AND duration_sec IS NOT NULL GROUP BY track_key
     HAVING plays >= ${SKIPPED_MIN_PLAYS} AND skipped >= ${SKIPPED_MIN_TIMES}
     ORDER BY 1.0 * skipped / plays DESC, skipped DESC, newest DESC LIMIT ${RANKS}`,
  ).map(({ title, artist, skipped, plays }) => ({ title, artist, skipped, plays }));
