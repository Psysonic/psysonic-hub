// Backups of the listening statistics: one per day in the data dir, the newest seven stay.
import fs from 'node:fs';
import path from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { setImmediate as nextTurn } from 'node:timers/promises';

import type { StatsBackupInfo } from '../../shared/stats.ts';
import { inTransaction, isNewer, openStatsFile, replaceWith, type StatsDb } from './database.ts';
import { cleanDevice, IMPORT_SOURCES, takeIn } from './plays.ts';

const KEEP = 7;
const BACKUP_HOUR = 4;
const NAME = /^stats-\d{4}-\d{2}-\d{2}\.db$/;
/** The message of the error when a newer hub made the backup. */
export const NEWER_BACKUP = 'newer_backup';

const pad = (n: number) => String(n).padStart(2, '0');
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function createBackups({ db, dataDir }: { db: StatsDb; dataDir: string }) {
  const dir = path.join(dataDir, 'stats-backups');
  const isEmpty = () => !db.prepare('SELECT 1 FROM plays LIMIT 1').get();

  /** Newest first. */
  function list(): StatsBackupInfo[] {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((f) => NAME.test(f)).sort().reverse().map((name) => {
      const { mtime, size } = fs.statSync(path.join(dir, name));
      return { name, madeAt: mtime.toISOString(), bytes: size };
    });
  }

  /** A complete copy at `file`; a copy that fails half way never replaces an earlier one. */
  async function replaceCopy(file: string) {
    const part = `${file}.part`;
    fs.rmSync(part, { force: true });
    await backup(db, part);
    fs.renameSync(part, file);
  }

  async function makeToday(now = new Date()) {
    fs.mkdirSync(dir, { recursive: true });
    await replaceCopy(path.join(dir, `stats-${dayOf(now)}.db`));
    for (const old of list().slice(KEEP)) fs.rmSync(path.join(dir, old.name), { force: true });
  }

  /** Makes today's backup once it is due: from 04:00 on, or right away when yesterday's is missing too. */
  async function makeIfDue(now = new Date()) {
    const newest = list()[0]?.name ?? '';
    if (newest >= `stats-${dayOf(now)}.db` || isEmpty()) return false;
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (now.getHours() < BACKUP_HOUR && newest >= `stats-${dayOf(yesterday)}.db`) return false;
    await makeToday(now);
    return true;
  }

  return {
    list,
    makeToday,
    makeIfDue,
    /** The file of a stored backup, or null for a name that is none. */
    fileOf: (name: unknown) => {
      const file = typeof name === 'string' && NAME.test(name) ? path.join(dir, name) : null;
      return file && fs.existsSync(file) ? file : null;
    },
    /** A fresh copy for downloading; the caller deletes it. */
    copyTo: (file: string) => backup(db, file),
    removeAll: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

const RESTORED = {
  id: 'entry_id', startedAt: 'started_at', tzOffsetMin: 'tz_offset', listenedSec: 'listened_sec', durationSec: 'duration_sec',
  completion: 'completion', endReason: 'end_reason', title: 'title', artist: 'artist', album: 'album', albumArtist: 'album_artist',
  genre: 'genre', year: 'year', coverArt: 'cover_art',
};

/** Where the listens of a backup can come from; what only waited for the user's yes is not part of it. */
const RESTORED_SOURCES = ['psysonic', ...IMPORT_SOURCES] as const;
/** Listens taken in at once; the hub answers everything else in between. */
const RESTORE_CHUNK = 200;

/** Fills an empty database with the listens of a backup. Returns how many listens it did not take in. */
async function takeOver(from: StatsDb, to: StatsDb): Promise<number> {
  const listens = RESTORED_SOURCES.map((s) => `'${s}'`).join(', ');
  const inFile = Number(from.prepare(`SELECT count(*) AS n FROM plays WHERE source IN (${listens})`).get()?.n);
  const devices = from.prepare('SELECT id, name, kind FROM devices').all().map(cleanDevice).filter((d) => d !== null);
  // In the order of the table itself: any index would have all remaining rows sorted again for every chunk.
  const rows = from.prepare(
    `SELECT n, ${Object.entries(RESTORED).map(([k, c]) => `${c} AS ${k}`).join(', ')} FROM plays NOT INDEXED
     WHERE device_id = ? AND source = ? AND n > ? ORDER BY n LIMIT ${RESTORE_CHUNK}`,
  );
  let stored = 0;
  // The devices first: an import is matched with what they reported.
  for (const source of RESTORED_SOURCES) {
    for (const device of devices) {
      for (let last = 0; ;) {
        const chunk = rows.all(device.id, source, last);
        if (chunk.length) stored += inTransaction(to, () => takeIn(to, device, source, chunk)).stored;
        await nextTurn();
        if (chunk.length < RESTORE_CHUNK) break;
        last = Number(chunk.at(-1)!.n);
      }
    }
  }
  return inFile - stored;
}

/**
 * Replaces every stored listen with those of a backup file. The rows are read and checked like listens a device
 * sends, so a damaged or foreign file cannot bring its own tables or triggers along. Throws when it is not a backup;
 * the stored listens then stay as they were. The new ones are put together in `workFile`, piece by piece, and take the
 * place of the old ones in a single step. What a device sends meanwhile it sends again: the epoch changes.
 * Returns how many listens there are now, and how many of the backup could not be used.
 */
export async function restoreFrom(db: StatsDb, file: string, workFile: string): Promise<{ plays: number; rejected: number }> {
  const from = new DatabaseSync(file, { readOnly: true });
  let work: StatsDb | undefined;
  try {
    from.exec('PRAGMA trusted_schema = OFF');
    if (isNewer(from)) throw new Error(NEWER_BACKUP);
    work = openStatsFile(workFile);
    work.exec('PRAGMA journal_mode = MEMORY; PRAGMA synchronous = OFF; PRAGMA cache_size = -16000'); // thrown away when anything goes wrong
    const rejected = await takeOver(from, work);
    const plays = Number(work.prepare('SELECT count(*) AS n FROM plays').get()?.n);
    if (!plays) throw new Error('the backup holds no listens');
    work.close();
    work = undefined;
    await replaceWith(db, workFile);
    return { plays, rejected };
  } finally {
    from.close();
    work?.close();
    fs.rmSync(workFile, { force: true });
  }
}
