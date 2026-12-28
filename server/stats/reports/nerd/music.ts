import type { StatsNerdReports } from '../../../../shared/stats.ts';
import { type Collector, entryOf, type Listen, yearOf } from './listens.ts';

/** The release year, unless it can only come from a broken tag. */
const releasedIn = ({ year, day }: Listen) => (year !== null && year >= 1900 && year <= yearOf(day) + 1 ? year : undefined);

/** Listens per decade of release, without gaps. */
export function decade(): Collector<StatsNerdReports['decade']> {
  const plays = new Map<number, number>();
  return {
    add(listen) {
      const year = releasedIn(listen);
      if (year === undefined) return;
      const own = Math.floor(year / 10) * 10;
      plays.set(own, (plays.get(own) ?? 0) + 1);
    },
    result() {
      if (!plays.size) return [];
      const first = Math.min(...plays.keys());
      const last = Math.max(...plays.keys());
      return Array.from({ length: (last - first) / 10 + 1 }, (_, i) => {
        const own = first + i * 10;
        return { decade: own, plays: plays.get(own) ?? 0 };
      });
    },
  };
}

/** How old each album was in the year it was first heard. */
export function discoveryAges(): Collector<number[]> {
  type Album = { firstYear: number; released?: number };
  const albums = new Map<string, Album>();
  return {
    add(listen) {
      if (listen.albumKey === null) return;
      const heard = yearOf(listen.day);
      const own = entryOf(albums, listen.albumKey, (): Album => ({ firstYear: heard }));
      own.firstYear = Math.min(own.firstYear, heard);
      const released = releasedIn(listen);
      if (released !== undefined) own.released = Math.min(own.released ?? released, released);
    },
    result: () => [...albums.values()].flatMap((a) => (a.released === undefined ? [] : [Math.max(0, a.firstYear - a.released)])),
  };
}

const AGES: { from: number; to?: number }[] = [
  { from: 0, to: 0 }, { from: 1, to: 2 }, { from: 3, to: 5 }, { from: 6, to: 10 }, { from: 11, to: 20 }, { from: 21 },
];

export const discoveryAge = (ages: number[]): StatsNerdReports['discoveryAge'] =>
  AGES.map((a) => ({ ...a, albums: ages.filter((y) => y >= a.from && y <= (a.to ?? Infinity)).length }));
