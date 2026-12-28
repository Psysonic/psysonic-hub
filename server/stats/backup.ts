// Backups of the listening statistics: one per day in the data dir, the newest seven stay.
import fs from 'node:fs';
import path from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

import type { StatsBackupInfo } from '../../shared/stats.ts';
import { FORGET_ALL, inTransaction, newEpoch, type StatsDb } from './database.ts';
import { cleanDevice, IMPORT_SOURCES, takeIn } from './plays.ts';

const KEEP = 7;
const BACKUP_HOUR = 4;
const NAME = /^stats-\d{4}-\d{2}-\d{2}\.db$/;
const RESTORE_CHUNK = 1000;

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
  async function copyTo(file: string) {
    const part = `${file}.part`;
    fs.rmSync(part, { force: true });
    await backup(db, part);
    fs.renameSync(part, file);
  }

  async function makeToday(now = new Date()) {
    fs.mkdirSync(dir, { recursive: true });
    await copyTo(path.join(dir, `stats-${dayOf(now)}.db`));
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
    copyTo,
    removeAll: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

const RESTORED = {
  id: 'entry_id', startedAt: 'started_at', tzOffsetMin: 'tz_offset', listenedSec: 'listened_sec', durationSec: 'duration_sec',
  completion: 'completion', endReason: 'end_reason', title: 'title', artist: 'artist', album: 'album', albumArtist: 'album_artist',
  genre: 'genre', year: 'year', coverArt: 'cover_art',
};

/**
 * Replaces every stored listen with those of a backup file. The rows are read and checked like listens a device
 * sends, so a damaged or foreign file cannot bring its own tables or triggers along. Throws when it is not a backup;
 * the stored listens then stay as they were. Returns how many listens it holds.
 */
export function restoreFrom(db: StatsDb, file: string): number {
  const from = new DatabaseSync(file, { readOnly: true });
  try {
    from.exec('PRAGMA trusted_schema = OFF');
    const devices = from.prepare('SELECT id, name, kind FROM devices').all().map(cleanDevice);
    const rows = from.prepare(
      `SELECT ${Object.entries(RESTORED).map(([k, c]) => `${c} AS ${k}`).join(', ')} FROM plays
       WHERE device_id = ? AND source = ? ORDER BY n LIMIT ${RESTORE_CHUNK} OFFSET ?`,
    );
    return inTransaction(db, () => {
      db.exec(FORGET_ALL);
      let stored = 0;
      for (const device of devices) {
        for (const source of ['psysonic', ...IMPORT_SOURCES] as const) {
          for (let at = 0; device; at += RESTORE_CHUNK) {
            const chunk = rows.all(device.id, source, at);
            if (chunk.length) stored += takeIn(db, device, source, chunk).stored;
            if (chunk.length < RESTORE_CHUNK) break;
          }
        }
      }
      if (!stored) throw new Error('the backup holds no listens');
      newEpoch(db);
      return stored;
    });
  } finally {
    from.close();
  }
}
