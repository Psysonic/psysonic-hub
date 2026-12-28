// The numbers behind the player statistics and the yearly recap in Psysonic, over all devices. They follow the rules
// Psysonic uses for its own history, so switching between "this device" and "all devices" compares like with like.
import type { StatsHistoryDay, StatsHistoryDayTotals, StatsHistoryRecap, StatsHistoryYear, StatsRecapItem } from '../../../shared/stats.ts';
import type { StatsDb } from '../database.ts';
import { createQuery, type Query } from './scope.ts';
import { hours } from './totals.ts';

const TOP = 5;
const MAX_DAYS = 90;
/** Silence after which the next listen starts a new session. */
const SESSION_GAP_MS = 30 * 60_000;

interface Span { startedAt: number; listenedSec: number }

/** How many sessions the listens form, and the seconds listened within the longest one. `plays` is sorted by start. */
export function sessions(plays: Span[]): { count: number; longestSec: number } {
  let count = 0;
  let longestSec = 0;
  let current = 0;
  let end = -Infinity;
  for (const { startedAt, listenedSec } of plays) {
    if (startedAt - end > SESSION_GAP_MS) {
      count++;
      current = 0;
    }
    current += listenedSec;
    longestSec = Math.max(longestSec, current);
    end = Math.max(end, startedAt + listenedSec * 1000);
  }
  return { count, longestSec };
}

const spans = (q: Query, where = '1') =>
  q.all<Span>(`SELECT started_at AS startedAt, listened_sec AS listenedSec FROM ${q.inYear} WHERE ${where} ORDER BY started_at`);

const query = (db: StatsDb, year: number) => createQuery(db, { year, today: '' });

/** An imported listen does not say whether it was played to the end, so it counts for neither. */
const COMPLETION = `coalesce(sum(completion = 'full'), 0) AS fullCount, coalesce(sum(completion = 'partial'), 0) AS partialCount`;

export function historyYear(db: StatsDb, year: number): StatsHistoryYear {
  const q = query(db, year);
  const [sums] = q.all<Omit<StatsHistoryYear['summary'], 'sessionCount'>>(
    `SELECT coalesce(sum(listened_sec), 0) AS totalListenedSec, count(*) AS trackPlayCount,
       count(DISTINCT track_key) AS uniqueTrackCount, count(DISTINCT day) AS listeningDayCount, ${COMPLETION}
     FROM ${q.inYear}`,
  );
  const [bounds] = q.all<StatsHistoryYear['bounds']>(
    `SELECT CAST(substr(min(day), 1, 4) AS INTEGER) AS minYear, CAST(substr(max(day), 1, 4) AS INTEGER) AS maxYear FROM ${q.ever}`,
  );
  return {
    summary: { ...sums, sessionCount: sessions(spans(q)).count },
    heatmap: q.all(`SELECT day AS date, count(*) AS trackPlayCount FROM ${q.inYear} GROUP BY day ORDER BY day`),
    bounds,
  };
}

type Row = StatsHistoryDay['tracks'][number] & { day: string };

const dayTotals = (newestFirst: Row[]): StatsHistoryDayTotals => ({
  totalListenedSec: newestFirst.reduce((sum, p) => sum + p.listenedSec, 0),
  sessionCount: sessions(newestFirst.map((p) => ({ startedAt: p.startedAtMs, listenedSec: p.listenedSec })).reverse()).count,
  trackPlayCount: newestFirst.length,
  fullCount: newestFirst.filter((p) => p.completion === 'full').length,
  partialCount: newestFirst.filter((p) => p.completion === 'partial').length,
});

const listensOf = (db: StatsDb, where: string, value: string | number) =>
  db.prepare(
    `SELECT day, title, artist, listened_sec AS listenedSec, completion, started_at AS startedAtMs
     FROM counted WHERE ${where} ORDER BY started_at DESC, n DESC`,
  ).all(value) as unknown as Row[];

/** The listens of one local day, newest first. */
export function historyDay(db: StatsDb, date: string): StatsHistoryDay {
  const rows = listensOf(db, 'day = ?', date);
  return { totals: dayTotals(rows), tracks: rows.map(({ day: _, ...track }) => track) };
}

/** The latest days with music, newest first. */
export function historyDays(db: StatsDb, limit: number): (StatsHistoryDayTotals & { date: string })[] {
  const count = Math.min(MAX_DAYS, Math.max(1, Math.round(limit)));
  const byDay = new Map<string, Row[]>();
  for (const row of listensOf(db, 'day IN (SELECT DISTINCT day FROM counted ORDER BY day DESC LIMIT ?)', count)) {
    byDay.set(row.day, [...(byDay.get(row.day) ?? []), row]);
  }
  return [...byDay].sort(([a], [b]) => (a < b ? 1 : -1)).map(([date, rows]) => ({ date, ...dayTotals(rows) }));
}

/** The most listened, by time. The names come from the newest listen of each group. */
const most = (q: Query, key: string, columns: string, where = '1') =>
  q.all<StatsRecapItem & { newest: number }>(
    `SELECT ${columns}, sum(listened_sec) AS listenedSec, count(*) AS playCount, max(started_at) AS newest
     FROM ${q.inYear} WHERE ${key} IS NOT NULL AND ${where} GROUP BY ${key} ORDER BY listenedSec DESC, name LIMIT ${TOP}`,
  ).map(({ newest: _, ...item }) => item);

export function historyRecap(db: StatsDb, year: number): StatsHistoryRecap {
  const q = query(db, year);
  // The leading artist again as a condition, so that no name has to be put into the query text.
  const leader = `artist_key = (SELECT artist_key FROM ${q.inYear} GROUP BY artist_key ORDER BY sum(listened_sec) DESC, artist LIMIT 1)`;
  const [found] = q.all<{ count: number }>(
    `SELECT count(*) AS count FROM (SELECT min(day) AS first FROM ${q.ever} GROUP BY artist_key) WHERE first BETWEEN :from AND :to`,
  );
  const [busiest] = q.all<NonNullable<StatsHistoryRecap['busiestDay']>>(
    `SELECT day AS date, sum(listened_sec) AS listenedSec, count(*) AS playCount
     FROM ${q.inYear} GROUP BY day ORDER BY listenedSec DESC, day LIMIT 1`,
  );
  const all = spans(q);
  return {
    topArtists: most(q, 'artist_key', 'artist AS name, NULL AS secondary'),
    topAlbums: most(q, 'album_key', 'album AS name, coalesce(album_artist, artist) AS secondary'),
    topTracks: most(q, 'track_key', 'title AS name, artist AS secondary'),
    topGenres: most(q, 'genre', 'genre AS name, NULL AS secondary'),
    topArtistTracks: most(q, 'track_key', 'title AS name, artist AS secondary', leader),
    topArtistSessionCount: sessions(spans(q, leader)).count,
    hourlyPlayCounts: hours(q),
    totalListenedSec: all.reduce((sum, p) => sum + p.listenedSec, 0),
    longestSessionSec: sessions(all).longestSec,
    newArtistCount: found.count,
    busiestDay: busiest ?? null,
  };
}
