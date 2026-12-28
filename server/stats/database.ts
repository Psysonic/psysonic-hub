// The listening statistics' database: one SQLite file in the data dir.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const STATS_FILE = 'stats.db';
const SCHEMA_VERSION = 1;

// Every listen is kept. One that another device (or an imported history) also reported points to the listen that
// counts in `dup_of`; reports read the view `counted` and never see it twice. A history that is only being checked is
// stored as 'lastfm-pending' or 'navidrome-pending' and counts nowhere until the user takes it over.
const SCHEMA = `
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
  CREATE TABLE devices (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT, last_seen INTEGER NOT NULL) STRICT;
  CREATE TABLE plays (
    n INTEGER PRIMARY KEY,
    device_id TEXT NOT NULL,
    entry_id TEXT NOT NULL,
    source TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    tz_offset INTEGER NOT NULL,
    day TEXT NOT NULL,
    hour INTEGER NOT NULL,
    listened_sec INTEGER NOT NULL,
    duration_sec INTEGER,
    completion TEXT,
    end_reason TEXT,
    title TEXT NOT NULL,
    artist TEXT NOT NULL,
    album TEXT,
    album_artist TEXT,
    genre TEXT,
    year INTEGER,
    cover_art TEXT,
    track_key TEXT NOT NULL,
    artist_key TEXT NOT NULL,
    album_key TEXT,
    dup_of INTEGER REFERENCES plays (n),
    UNIQUE (device_id, entry_id)
  ) STRICT;
`;

/** The title half of `track_key`, for sources that name the artists of a track differently. */
export const TITLE_KEY = 'substr(track_key, instr(track_key, char(31)) + 1)';

// Holds no data of its own, so it is brought up to date whenever the database is opened.
const DERIVED = `
  CREATE INDEX IF NOT EXISTS plays_day ON plays (day);
  CREATE INDEX IF NOT EXISTS plays_track ON plays (track_key, started_at);
  CREATE INDEX IF NOT EXISTS plays_title ON plays (${TITLE_KEY}, started_at);
  CREATE INDEX IF NOT EXISTS plays_source ON plays (source, started_at, dup_of);
  CREATE INDEX IF NOT EXISTS plays_dup ON plays (dup_of) WHERE dup_of IS NOT NULL;
  DROP VIEW IF EXISTS counted;
  CREATE VIEW counted AS SELECT * FROM plays WHERE dup_of IS NULL AND source NOT LIKE '%-pending';
`;

export type StatsDb = DatabaseSync;

/** Opens the database and creates it on the first start. ':memory:' is for tests. */
export function openStatsDb(dataDir: string): StatsDb {
  const db = new DatabaseSync(dataDir === ':memory:' ? dataDir : path.join(dataDir, STATS_FILE), { timeout: 5000 });
  const version = Number(db.prepare('PRAGMA user_version').get()?.user_version);
  if (version > SCHEMA_VERSION) {
    db.close();
    throw new Error(`${STATS_FILE} was written by a newer version of the hub`);
  }
  if (version === 0) {
    inTransaction(db, () => {
      db.exec(SCHEMA);
      db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
      newEpoch(db);
    });
  }
  inTransaction(db, () => db.exec(DERIVED));
  return db;
}

/** Empties the database, a half finished import included. */
export const FORGET_ALL = "DELETE FROM plays; DELETE FROM devices; DELETE FROM meta WHERE key LIKE 'import-%';";

/** All or nothing: an error rolls everything back. */
export function inTransaction<T>(db: StatsDb, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = work();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** Marks the stored listens as replaced, so the devices know that the hub may miss some they already sent. */
export const newEpoch = (db: StatsDb) =>
  void db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('epoch', ?)").run(crypto.randomUUID());

export const epochOf = (db: StatsDb) => String(db.prepare("SELECT value FROM meta WHERE key = 'epoch'").get()?.value);
