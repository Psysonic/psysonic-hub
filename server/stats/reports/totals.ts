import type { StatsOverview, StatsTotals } from '../../../shared/stats.ts';
import { dayNumber, type Report } from './scope.ts';

/** Listens per local day. */
export const calendar: Report<StatsOverview['calendar']> = ({ inYear, all }) =>
  all(`SELECT day, count(*) AS plays FROM ${inYear} GROUP BY day ORDER BY day`);

/** The most days in a row with music. `days` is sorted. */
export function longestStreak(days: string[]): number {
  let best = 0;
  let run = 0;
  let before = NaN;
  for (const day of days.map(dayNumber)) {
    run = day === before + 1 ? run + 1 : 1;
    best = Math.max(best, run);
    before = day;
  }
  return best;
}

export const totals: Report<StatsTotals> = (q) => {
  const [sums] = q.all<Omit<StatsTotals, 'days' | 'longestStreak'>>(
    `SELECT coalesce(sum(listened_sec), 0) AS listenedSec, count(*) AS plays, count(DISTINCT track_key) AS tracks FROM ${q.inYear}`,
  );
  const days = calendar(q).map((d) => d.day);
  return { ...sums, days: days.length, longestStreak: longestStreak(days) };
};

/** Listens per local hour, 0 to 23. */
export const hours: Report<number[]> = ({ inYear, all }) => {
  const out = new Array<number>(24).fill(0);
  for (const r of all<{ hour: number; plays: number }>(`SELECT hour, count(*) AS plays FROM ${inYear} GROUP BY hour`)) {
    out[r.hour] = r.plays;
  }
  return out;
};
