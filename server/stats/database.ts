// The listening statistics' database: one SQLite file in the data dir.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setImmediate as nextTurn } from 'node:timers/promises';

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

/** What makes a row of `plays` count: it stands for itself and is taken over. */
export const COUNTS = "dup_of IS NULL AND source NOT LIKE '%-pending'";

// Holds no data of its own, so it is brought up to date whenever the database is opened.
const INDEXES = {
  plays_day: 'plays (day)',
  plays_start: 'plays (started_at)',
  plays_track: 'plays (track_key, started_at)',
  plays_title: `plays (${TITLE_KEY}, started_at)`,
  plays_source: 'plays (source, started_at, dup_of)',
  plays_dup: 'plays (dup_of) WHERE dup_of IS NOT NULL',
};
const CREATE_INDEXES = Object.entries(INDEXES).map(([name, on]) => `CREATE INDEX IF NOT EXISTS ${name} ON ${on};`);
const VIEW = `
  DROP VIEW IF EXISTS counted;
  CREATE VIEW counted AS SELECT * FROM plays WHERE ${COUNTS};
`;

export type StatsDb = DatabaseSync;

/** 0: none of ours. */
const versionOf = (db: StatsDb) => Number(db.prepare('PRAGMA user_version').get()?.user_version);
/** True when a newer hub wrote the file: this one cannot know what its tables mean. */
export const isNewer = (db: StatsDb) => versionOf(db) > SCHEMA_VERSION;

/** Opens the database and creates it on the first start. ':memory:' is for tests. */
export const openStatsDb = (dataDir: string): StatsDb =>
  openStatsFile(dataDir === ':memory:' ? dataDir : path.join(dataDir, STATS_FILE));

export function openStatsFile(file: string): StatsDb {
  const db = new DatabaseSync(file, { timeout: 5000 });
  if (isNewer(db)) {
    db.close();
    throw new Error(`${path.basename(file)} was written by a newer version of the hub`);
  }
  if (versionOf(db) === 0) {
    inTransaction(db, () => {
      db.exec(SCHEMA);
      db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
      newEpoch(db);
    });
  }
  inTransaction(db, () => db.exec(CREATE_INDEXES.join('') + VIEW));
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

/**
 * Puts the listens of another database in the place of the stored ones, in a single step. The indexes would make it
 * several times slower, so they are built afterwards, with a pause for everything else after each. Without them the
 * hub is slower for a moment, not wrong, and the next start would make up for a missing one.
 */
export async function replaceWith(db: StatsDb, file: string) {
  db.prepare('ATTACH ? AS restored').run(file);
  db.exec('PRAGMA foreign_keys = OFF'); // `dup_of` is right as a whole, and checking it row by row needs an index
  try {
    inTransaction(db, () => {
      db.exec(Object.keys(INDEXES).map((name) => `DROP INDEX IF EXISTS main.${name};`).join(''));
      db.exec(`${FORGET_ALL} INSERT INTO devices SELECT * FROM restored.devices; INSERT INTO plays SELECT * FROM restored.plays;`);
      newEpoch(db);
    });
  } finally {
    db.exec('PRAGMA foreign_keys = ON; DETACH restored');
  }
  for (const index of CREATE_INDEXES) {
    await nextTurn();
    db.exec(index);
  }
}

/** Marks the stored listens as replaced, so the devices know that the hub may miss some they already sent. */
export const newEpoch = (db: StatsDb) =>
  void db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('epoch', ?)").run(crypto.randomUUID());

export const epochOf = (db: StatsDb) => String(db.prepare("SELECT value FROM meta WHERE key = 'epoch'").get()?.value);
