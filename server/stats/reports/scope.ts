// What a report looks at: one year, on all devices or on one.
import type { SQLInputValue } from 'node:sqlite';

import type { StatsDb } from '../database.ts';

export interface Scope {
  year: number;
  /** Undefined = all devices. */
  device?: string;
  /** Today, as YYYY-MM-DD. */
  today: string;
}
/** A report: plain numbers for the page, which adds the words. A new one goes into its own file and into index.ts. */
export type Report<T> = (q: Query) => T;

export interface Query {
  scope: Scope;
  /** The listens of the year. */
  inYear: string;
  /** The listens of all years, up to the end of the year. */
  untilYearEnd: string;
  /** The listens of all years. */
  ever: string;
  /** Runs a query. `:from`, `:to`, `:device` and `:today` are filled in where the text uses them. */
  all: <Row>(sql: string) => Row[];
}

/**
 * The listens of one device include those that count for another one: "this device" shows what it played,
 * "all devices" counts a listen that two of them reported once.
 */
export function createQuery(db: StatsDb, scope: Scope): Query {
  // The + keeps SQLite off the index on device_id: it leads to every row one by one, over ten times slower than reading
  // the days through theirs once a device has a long history.
  const source = scope.device ? 'plays WHERE +device_id = :device' : 'counted WHERE 1';
  const values: Record<string, SQLInputValue> = {
    from: `${scope.year}-01-01`, to: `${scope.year}-12-31`, device: scope.device ?? '', today: scope.today,
  };
  return {
    scope,
    inYear: `(SELECT * FROM ${source} AND day BETWEEN :from AND :to)`,
    untilYearEnd: `(SELECT * FROM ${source} AND day <= :to)`,
    ever: `(SELECT * FROM ${source})`,
    all: <Row>(sql: string) => {
      const used = Object.fromEntries(Object.entries(values).filter(([k]) => new RegExp(`:${k}\\b`).test(sql)));
      return db.prepare(sql).all(used) as Row[];
    },
  };
}

const DAY_MS = 86_400_000;
/** Days as whole numbers, to count and compare them. */
export const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
