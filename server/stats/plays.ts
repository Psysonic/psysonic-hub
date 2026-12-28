// Taking in listens: checking them, storing each one once, and finding the ones two sources both reported.
import type { StatsDevice, StatsImportSource, StatsPlay } from '../../shared/stats.ts';
import { inTransaction, type StatsDb, TITLE_KEY } from './database.ts';

export const DEVICE_ID = /^[\w-]{4,64}$/;
const ENTRY_ID = /^[\w.-]{1,80}$/;
const EARLIEST_MS = Date.UTC(1990, 0, 1);
const CLOCK_SLACK_MS = 24 * 3_600_000;
const DAY_SEC = 86_400;
/** How far apart two starts may be when neither source knows the track's length. */
const UNKNOWN_LENGTH_SEC = 180;

/** '…-pending': found while a history is checked, not taken over yet. */
export type PlaySource = 'psysonic' | StatsImportSource | `${StatsImportSource}-pending`;

/** Imported listens stand under a device of their own, one per source. */
export const IMPORT_DEVICES: Record<StatsImportSource, StatsDevice> = {
  lastfm: { id: 'lastfm', name: 'Last.fm' },
  navidrome: { id: 'navidrome', name: 'Navidrome' },
};
export const IMPORT_SOURCES = Object.keys(IMPORT_DEVICES) as StatsImportSource[];
/** Where a listen comes from, taken over or not. */
const originOf = (source: string) => source.replace('-pending', '');

const text = (v: unknown, max: number): string | null => (typeof v === 'string' ? v.trim().slice(0, max) || null : null);
const whole = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v) : null;

/** Spelling that does not matter when comparing names: case, width and spacing. */
export const nameKey = (name: string) => name.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const joinKeys = (...names: string[]) => names.map(nameKey).join('\u001f');

function cleanPlay(raw: unknown, now: number) {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Partial<Record<keyof StatsPlay, unknown>>;
  const title = text(p.title, 500);
  const artist = text(p.artist, 500);
  const startedAt = whole(p.startedAt, EARLIEST_MS, now + CLOCK_SLACK_MS);
  const listenedSec = whole(p.listenedSec, 0, DAY_SEC);
  if (typeof p.id !== 'string' || !ENTRY_ID.test(p.id)) return null;
  if (!title || !artist || startedAt === null || listenedSec === null) return null;

  const album = text(p.album, 500);
  const albumArtist = text(p.albumArtist, 500);
  const tzOffset = whole(p.tzOffsetMin, -14 * 60, 14 * 60) ?? 0;
  const local = new Date(startedAt + tzOffset * 60_000).toISOString();
  return {
    entry_id: p.id,
    started_at: startedAt,
    tz_offset: tzOffset,
    day: local.slice(0, 10),
    hour: Number(local.slice(11, 13)),
    listened_sec: listenedSec,
    duration_sec: whole(p.durationSec, 1, DAY_SEC),
    completion: text(p.completion, 20),
    end_reason: text(p.endReason, 40),
    title,
    artist,
    album,
    album_artist: albumArtist,
    genre: text(p.genre, 200),
    year: whole(p.year, 1000, 3000),
    cover_art: text(p.coverArt, 200),
    track_key: joinKeys(artist, title),
    artist_key: nameKey(artist),
    album_key: album && joinKeys(albumArtist ?? artist, album),
  };
}
type CleanPlay = NonNullable<ReturnType<typeof cleanPlay>>;
type MatchedPlay = Pick<CleanPlay, 'track_key' | 'artist_key' | 'started_at' | 'duration_sec'>;

const COLUMNS = [
  'device_id', 'source', 'entry_id', 'started_at', 'tz_offset', 'day', 'hour', 'listened_sec', 'duration_sec', 'completion',
  'end_reason', 'title', 'artist', 'album', 'album_artist', 'genre', 'year', 'cover_art', 'track_key', 'artist_key', 'album_key',
];

/**
 * Last.fm knows only the main artist of a track that Psysonic lists with all of them ("Band" and "Band • Guest").
 * Both names already belong to the same title at the same time.
 */
function sameArtist(a: string, b: string): boolean {
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return long.startsWith(short) && !/^[\p{L}\p{N}]/u.test(long.slice(short.length));
}

/** Two listens are one when their starts lie closer together than the track is long. The nearest comes first. */
const NEAR = `
  p.dup_of IS NULL AND p.started_at BETWEEN :started_at - ${DAY_SEC * 1000} AND :started_at + ${DAY_SEC * 1000}
  AND abs(p.started_at - :started_at)
    < 1000 * coalesce(max(p.duration_sec, :duration_sec), p.duration_sec, :duration_sec, ${UNKNOWN_LENGTH_SEC})`;
const NEAREST_FIRST = 'ORDER BY abs(p.started_at - :started_at), p.n';
const SAME_ORIGIN = "source IN (:origin, :origin || '-pending')";

/**
 * Finds the doubles of a listen. The devices are compared with each other first and never with an import in the way,
 * so an imported history can be removed again and leaves their listens as if it had never been there. A listen of
 * Psysonic always wins over an imported one: it knows how long the track really played. Between two imported
 * histories the one taken over first wins. Each listen takes at most one report per device and per history, so plays
 * in a loop are matched pair by pair and none of them disappears.
 */
function prepareMatching(db: StatsDb) {
  const onOtherDevice = db.prepare(`
    SELECT p.n, p.listened_sec FROM plays p
    WHERE p.track_key = :track_key AND p.source = 'psysonic' AND p.device_id <> :device_id AND ${NEAR}
      AND NOT EXISTS (SELECT 1 FROM plays d WHERE d.dup_of = p.n AND d.device_id = :device_id)
    ${NEAREST_FIRST} LIMIT 1`);
  const title = `${TITLE_KEY.replaceAll('track_key', 'p.track_key')} = ${TITLE_KEY.replaceAll('track_key', ':track_key')}`;
  const free = (from: string) => db.prepare(`
    SELECT p.n, p.artist_key FROM plays p
    WHERE ${title} AND ${from} AND ${NEAR}
      AND NOT EXISTS (SELECT 1 FROM plays d WHERE d.dup_of = p.n AND d.${SAME_ORIGIN})
    ${NEAREST_FIRST}`);
  const onDevices = free("p.source = 'psysonic'");
  // Only what is taken over: an entry that counts must never stand behind one that may be cancelled.
  const inOtherImport = free("p.source NOT IN ('psysonic', :origin) AND p.source NOT LIKE '%-pending'");
  const imported = db.prepare(`
    SELECT p.n, p.artist_key, p.source, (SELECT group_concat(d.source) FROM plays d WHERE d.dup_of = p.n) AS doubles
    FROM plays p WHERE ${title} AND p.source <> 'psysonic' AND ${NEAR} ${NEAREST_FIRST}`);
  const importsOf = db.prepare("SELECT source FROM plays WHERE dup_of = ? AND source <> 'psysonic'");
  // Two entries of one history are doubles only with the very same start: starts alone cannot tell a loop from a double.
  const sameImport = db.prepare(`
    SELECT coalesce(dup_of, n) AS n FROM plays
    WHERE track_key = :track_key AND ${SAME_ORIGIN} AND started_at = :started_at AND n < :n
    ORDER BY n LIMIT 1`);
  const pointTo = db.prepare('UPDATE plays SET dup_of = :to WHERE n = :from OR dup_of = :from');

  type ByTitle = { n: number; artist_key: string }[];
  const byArtist = (rows: unknown, artistKey: string) => (rows as ByTitle).find((r) => sameArtist(r.artist_key, artistKey))?.n;

  return {
    fromImport(n: number, source: string, { track_key, artist_key, started_at, duration_sec }: MatchedPlay) {
      const origin = originOf(source);
      const near = { track_key, started_at, duration_sec, origin };
      const to = sameImport.get({ track_key, started_at, origin, n })?.n
        ?? byArtist(onDevices.all(near), artist_key)
        ?? byArtist(inOtherImport.all(near), artist_key);
      if (to) pointTo.run({ from: n, to: Number(to) });
    },
    fromDevice(n: number, deviceId: string, play: CleanPlay) {
      const { track_key, artist_key, started_at, duration_sec, listened_sec } = play;
      let counts = n;
      const other = onOtherDevice.get({ track_key, started_at, duration_sec, device_id: deviceId });
      if (other) {
        // the longer listen counts, then the one that came first
        counts = listened_sec > Number(other.listened_sec) ? n : Number(other.n);
        pointTo.run(counts === n ? { from: Number(other.n), to: n } : { from: n, to: counts });
      }
      const matched = new Set(importsOf.all(counts).map((r) => originOf(String(r.source))));
      for (const entry of imported.all({ track_key, started_at, duration_sec })) {
        if (matched.size === IMPORT_SOURCES.length) return;
        const origins = [entry.source, ...String(entry.doubles ?? '').split(',').filter(Boolean)].map((s) => originOf(String(s)));
        if (!sameArtist(String(entry.artist_key), artist_key) || origins.some((o) => matched.has(o))) continue;
        pointTo.run({ from: Number(entry.n), to: counts });
        origins.forEach((o) => matched.add(o));
      }
    },
  };
}

/** Looks again for the doubles of imported entries that count for themselves: only those that wait for the user's yes, or all. */
export function matchAgain(db: StatsDb, onlyPending = false) {
  const match = prepareMatching(db);
  const rows = db.prepare(
    `SELECT n, source, track_key, artist_key, started_at, duration_sec FROM plays
     WHERE source <> 'psysonic' AND dup_of IS NULL ${onlyPending ? "AND source LIKE '%-pending'" : ''} ORDER BY n`,
  ).all() as unknown as (MatchedPlay & { n: number; source: string })[];
  for (const row of rows) match.fromImport(row.n, row.source, row);
}

/** Removes a finished import. What another history also knew counts from there again. */
export function removeImport(db: StatsDb, source: StatsImportSource) {
  db.prepare('UPDATE plays SET dup_of = NULL WHERE source <> :source AND dup_of IN (SELECT n FROM plays WHERE source = :source)').run({ source });
  db.prepare('DELETE FROM plays WHERE source = ?').run(source);
  matchAgain(db);
}

function prepareIntake(db: StatsDb) {
  const insert = db.prepare(
    `INSERT INTO plays (${COLUMNS.join(', ')}) VALUES (${COLUMNS.map((c) => `:${c}`).join(', ')})
     ON CONFLICT (device_id, entry_id) DO NOTHING`,
  );
  const match = prepareMatching(db);

  /** True when the listen is new. */
  return (deviceId: string, source: PlaySource, play: CleanPlay): boolean => {
    const { changes, lastInsertRowid } = insert.run({ ...play, device_id: deviceId, source });
    if (!changes) return false;
    if (source === 'psysonic') match.fromDevice(Number(lastInsertRowid), deviceId, play);
    else match.fromImport(Number(lastInsertRowid), source, play);
    return true;
  };
}

/** Stores a batch of listens. Sending the same ones again changes nothing. Runs inside the caller's transaction. */
export function takeIn(db: StatsDb, device: StatsDevice, source: PlaySource, plays: unknown[], now = Date.now(), onRejected?: (play: unknown) => void) {
  const add = prepareIntake(db);
  const out = { stored: 0, known: 0, rejected: 0 };
  db.prepare(
    `INSERT INTO devices (id, name, kind, last_seen) VALUES (:id, :name, :kind, :now)
     ON CONFLICT (id) DO UPDATE SET name = excluded.name, kind = excluded.kind, last_seen = excluded.last_seen`,
  ).run({ id: device.id, name: device.name, kind: device.kind ?? null, now });
  for (const raw of plays) {
    const play = cleanPlay(raw, now);
    if (!play) {
      out.rejected++;
      onRejected?.(raw);
    } else if (add(device.id, source, play)) out.stored++;
    else out.known++;
  }
  return out;
}

export const storePlays = (db: StatsDb, device: StatsDevice, plays: unknown[], now?: number) =>
  inTransaction(db, () => takeIn(db, device, 'psysonic', plays, now));

export function cleanDevice(raw: unknown): StatsDevice | null {
  if (!raw || typeof raw !== 'object') return null;
  const { id, name, kind } = raw as Record<string, unknown>;
  if (typeof id !== 'string' || !DEVICE_ID.test(id)) return null;
  return { id, name: text(name, 40) ?? id, kind: text(kind, 20) ?? undefined };
}
