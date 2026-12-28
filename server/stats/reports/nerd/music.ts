import type { StatsNerdReports } from '../../../../shared/stats.ts';
import type { Query } from '../scope.ts';

/** Release years outside of this come from broken tags. */
const PLAUSIBLE_YEAR = 'year BETWEEN 1900 AND CAST(substr(day, 1, 4) AS INTEGER) + 1';

/** Listens per decade of release, without gaps. */
export function decade({ ever, all }: Query): StatsNerdReports['decade'] {
  const rows = all<{ decade: number; plays: number }>(
    `SELECT year / 10 * 10 AS decade, count(*) AS plays FROM ${ever} WHERE ${PLAUSIBLE_YEAR} GROUP BY 1 ORDER BY 1`,
  );
  if (!rows.length) return [];
  const first = rows[0].decade;
  const plays = new Map(rows.map((r) => [r.decade, r.plays]));
  return Array.from({ length: (rows.at(-1)!.decade - first) / 10 + 1 }, (_, i) => {
    const d = first + i * 10;
    return { decade: d, plays: plays.get(d) ?? 0 };
  });
}

/** How old each album was in the year it was first heard. */
export const discoveryAges = ({ ever, all }: Query): number[] =>
  all<{ years: number }>(
    `SELECT max(0, firstYear - released) AS years FROM (
       SELECT CAST(substr(min(day), 1, 4) AS INTEGER) AS firstYear, min(CASE WHEN ${PLAUSIBLE_YEAR} THEN year END) AS released
       FROM ${ever} WHERE album_key IS NOT NULL GROUP BY album_key) WHERE released IS NOT NULL`,
  ).map((r) => r.years);

const AGES: { from: number; to?: number }[] = [
  { from: 0, to: 0 }, { from: 1, to: 2 }, { from: 3, to: 5 }, { from: 6, to: 10 }, { from: 11, to: 20 }, { from: 21 },
];

export const discoveryAge = (ages: number[]): StatsNerdReports['discoveryAge'] =>
  AGES.map((a) => ({ ...a, albums: ages.filter((y) => y >= a.from && y <= (a.to ?? Infinity)).length }));
