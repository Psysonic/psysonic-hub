import type { Query } from '../scope.ts';

export interface Listen {
  startedAt: number;
  day: string;
  hour: number;
  artistKey: string;
  artist: string;
  trackKey: string;
  title: string;
}

/** Every listen, oldest first: some findings depend on what came before. */
export const listensOf = ({ ever, all }: Query) =>
  all<Listen>(
    `SELECT started_at AS startedAt, day, hour, artist_key AS artistKey, artist, track_key AS trackKey, title
     FROM ${ever} ORDER BY started_at, n`,
  );

export const monthOf = (day: string) => day.slice(0, 7);

/** The listens in groups, each oldest first. */
export function groupBy(listens: Listen[], keyOf: (l: Listen) => string): Map<string, Listen[]> {
  const groups = new Map<string, Listen[]>();
  for (const l of listens) {
    const group = groups.get(keyOf(l));
    if (group) group.push(l);
    else groups.set(keyOf(l), [l]);
  }
  return groups;
}

/** Rankings end here. */
export const RANKS = 10;

/** The best of each group, the best groups first; the earlier group wins a tie. */
export function ranking<T>(groups: Iterable<Listen[]>, bestOf: (own: Listen[]) => T | undefined, valueOf: (found: T) => number): T[] {
  const found: T[] = [];
  for (const own of groups) {
    const best = bestOf(own);
    if (best) found.push(best);
  }
  return found.sort((a, b) => valueOf(b) - valueOf(a)).slice(0, RANKS);
}
