import { setImmediate as nextTurn } from 'node:timers/promises';

import type { Query } from '../scope.ts';

export interface Listen {
  day: string;
  hour: number;
  artistKey: string;
  artist: string;
  trackKey: string;
  title: string;
  albumKey: string | null;
  /** Release year. */
  year: number | null;
}

/** Works out one report while the listens pass by, oldest first. It keeps what the report needs, never the listens. */
export interface Collector<T> {
  add: (listen: Listen) => void;
  result: () => T;
}
type Results<C> = { [K in keyof C]: C[K] extends Collector<infer T> ? T : never };

/** Listens read in one go; the hub answers everything else in between. */
const PAGE = 1000;

/**
 * Shows every listen to all collectors, oldest first. A history can hold hundreds of thousands: it is never in memory
 * as a whole, and the remote control does not wait for it. A page counts rows, not listens, so each one takes the same
 * short time on a device with few listens too.
 */
async function readAll<C extends Record<string, Collector<unknown>>>({ counts, all }: Query, collectors: C): Promise<Results<C>> {
  const list = Object.values(collectors);
  const artistKeys = new Map<string, string>(); // one string per artist, however many collectors keep it
  let last = { at: -1, n: 0 };
  for (;;) {
    const rows = all<Listen & { at: number; n: number; counts: number }>(
      `SELECT started_at AS at, n, ${counts} AS counts, day, hour, artist_key AS artistKey, artist, track_key AS trackKey, title,
         album_key AS albumKey, year
       FROM plays WHERE (started_at, n) > (:at, :n) ORDER BY started_at, n LIMIT ${PAGE}`,
      last,
    );
    for (const row of rows) {
      if (!row.counts) continue;
      const key = artistKeys.get(row.artistKey);
      if (key === undefined) artistKeys.set(row.artistKey, row.artistKey);
      else row.artistKey = key;
      for (const collector of list) collector.add(row);
    }
    if (rows.length < PAGE) break;
    const { at, n } = rows.at(-1)!;
    last = { at, n };
    await nextTurn();
  }
  return Object.fromEntries(Object.entries(collectors).map(([name, c]) => [name, c.result()])) as Results<C>;
}

let running: Promise<unknown> = Promise.resolve();

/** `readAll`, one after the other: several at once would each keep their part of the history in memory. */
export function collect<C extends Record<string, Collector<unknown>>>(q: Query, collectors: C): Promise<Results<C>> {
  const mine = running.then(() => readAll(q, collectors));
  running = mine.catch(() => undefined);
  return mine;
}

export const monthOf = (day: string) => day.slice(0, 7);
export const yearOf = (day: string) => Number(day.slice(0, 4));

/** The entry of `map` for a key, made on first use. */
export function entryOf<K, V>(map: Map<K, V>, key: K, make: () => V): V {
  let entry = map.get(key);
  if (entry === undefined) map.set(key, (entry = make()));
  return entry;
}

/** Rankings end here. */
export const RANKS = 10;

/** The highest values first; the earlier entry wins a tie. */
export const ranking = <T>(found: T[], valueOf: (found: T) => number): T[] =>
  found.sort((a, b) => valueOf(b) - valueOf(a)).slice(0, RANKS);
