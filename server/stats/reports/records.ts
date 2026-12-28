import type { StatsRecords } from '../../../shared/stats.ts';
import { dayNumber, type Query, type Report } from './scope.ts';

/** A break counts for artists that are more than a one-off. */
const BREAK_MIN_PLAYS = 5;
const BREAK_MIN_DAYS = 14;
const JUMP_MIN_PLAYS = 5;
const ODD_MIN_PLAYS = 20;
const ODD_MIN_MONTHS = 3;

interface MonthArtist {
  month: number;
  key: string;
  artist: string;
  plays: number;
}

function biggestDay({ inYear, all }: Query) {
  return all<{ day: string; plays: number }>(
    `SELECT day, count(*) AS plays FROM ${inYear} GROUP BY day ORDER BY plays DESC, day LIMIT 1`,
  )[0];
}

/** The longest time an artist was away before coming back in this year. */
function longestBreak({ untilYearEnd, all, scope }: Query): StatsRecords['longestBreak'] {
  const rows = all<{ artist: string; day: string; previous: string }>(
    `SELECT artist, day, previous FROM (
       SELECT artist, day, lag(day) OVER w AS previous, count(*) OVER (PARTITION BY artist_key) AS plays
       FROM ${untilYearEnd} WINDOW w AS (PARTITION BY artist_key ORDER BY started_at))
     WHERE plays >= ${BREAK_MIN_PLAYS} AND previous IS NOT NULL AND day >= '${scope.year}-01-01'
     ORDER BY julianday(day) - julianday(previous) DESC, day LIMIT 1`,
  );
  if (!rows.length) return undefined;
  const days = dayNumber(rows[0].day) - dayNumber(rows[0].previous);
  return days >= BREAK_MIN_DAYS ? { artist: rows[0].artist, days } : undefined;
}

const byMonth = (rows: MonthArtist[]) => {
  const months = new Map<number, MonthArtist[]>();
  for (const r of rows) months.set(r.month, [...(months.get(r.month) ?? []), r]);
  return months;
};

/** The month whose artists differ most from the rest of the year (cosine distance of the listens per artist). */
function oddestMonth(months: Map<number, MonthArtist[]>): StatsRecords['oddestMonth'] {
  const enough = [...months].filter(([, rows]) => rows.reduce((sum, r) => sum + r.plays, 0) >= ODD_MIN_PLAYS);
  if (enough.length < ODD_MIN_MONTHS) return undefined;
  const year = new Map<string, number>();
  for (const rows of months.values()) for (const r of rows) year.set(r.key, (year.get(r.key) ?? 0) + r.plays);

  const likeness = (rows: MonthArtist[]) => {
    const own = new Map(rows.map((r) => [r.key, r.plays]));
    let dot = 0;
    let restSq = 0;
    for (const [key, total] of year) {
      const rest = total - (own.get(key) ?? 0);
      dot += rest * (own.get(key) ?? 0);
      restSq += rest * rest;
    }
    const ownSq = rows.reduce((sum, r) => sum + r.plays * r.plays, 0);
    return restSq ? dot / Math.sqrt(ownSq * restSq) : 1;
  };
  const [month] = enough.reduce((a, b) => (likeness(b[1]) < likeness(a[1]) ? b : a));
  return { month };
}

/** The most places an artist gained from one month to the next. */
function biggestJump(months: Map<number, MonthArtist[]>): StatsRecords['biggestJump'] {
  let best: StatsRecords['biggestJump'];
  for (const [month, rows] of months) {
    // A place is one more than the number of artists with more listens, so equal listens share a place.
    const place = (list: MonthArtist[], plays: number) => 1 + list.filter((r) => r.plays > plays).length;
    const before = new Map((months.get(month - 1) ?? []).map((r) => [r.key, r.plays]));
    for (const r of rows) {
      const earlier = before.get(r.key);
      if (earlier === undefined || r.plays < JUMP_MIN_PLAYS) continue;
      const places = place(months.get(month - 1) ?? [], earlier) - place(rows, r.plays);
      if (places > (best?.places ?? 0)) best = { artist: r.artist, places, month };
    }
  }
  return best;
}

/** The largest n with n days of at least n listens each. */
export function eddington(playsPerDay: number[]): number {
  const sorted = [...playsPerDay].sort((a, b) => b - a);
  const short = sorted.findIndex((plays, i) => plays < i + 1);
  return short < 0 ? sorted.length : short;
}

export const records: Report<StatsRecords> = (q) => {
  const months = byMonth(
    q.all<MonthArtist>(
      `SELECT CAST(substr(day, 6, 2) AS INTEGER) AS month, artist_key AS key, artist, count(*) AS plays
       FROM ${q.inYear} GROUP BY month, artist_key ORDER BY month, plays DESC, artist_key`,
    ),
  );
  const days = q.all<{ plays: number }>(`SELECT count(*) AS plays FROM ${q.inYear} GROUP BY day`);
  return {
    biggestDay: biggestDay(q),
    longestBreak: longestBreak(q),
    oddestMonth: oddestMonth(months),
    biggestJump: biggestJump(months),
    eddington: eddington(days.map((d) => d.plays)),
  };
};
