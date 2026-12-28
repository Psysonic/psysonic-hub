// /stats/*: the shared listening statistics. Devices send their listens here; the web page (and the apps) read the
// reports, and the page's settings back up, restore and delete them. See docs/PROTOCOL.md "Listening statistics".
import crypto from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import type { StatsImports, StatsRestoreResult, StatsStatus, StatsUploadResult } from '../../shared/stats.ts';
import type { createAuth } from '../auth.ts';
import { baseHeaders, type Headers, readJson, sendJson } from '../http.ts';
import { createBackups, NEWER_BACKUP, restoreFrom } from './backup.ts';
import { epochOf, FORGET_ALL, openStatsDb, type StatsDb } from './database.ts';
import { type ConnectedApps, createImport } from './import.ts';
import { cleanDevice, IMPORT_SOURCES, storePlays } from './plays.ts';
import { historyDay, historyDays, historyRecap, historyYear } from './reports/history.ts';
import { overview } from './reports/index.ts';
import { isNerdReport, nerd, nerdReport } from './reports/nerd/index.ts';

type Req = http.IncomingMessage;
type Res = http.ServerResponse;
type Handler = (req: Req, res: Res, url: URL) => void | Promise<void>;

const MAX_UPLOAD_BYTES = 1024 * 1024;
const MAX_PLAYS = 500;
const MAX_RESTORE_BYTES = 512 * 1024 * 1024;
const BACKUP_CHECK_MS = 10 * 60_000;
const BACKUP_TYPE = 'application/vnd.sqlite3';
// Any origin, but never with credentials: a browser then sends no cookie cross-site, so a foreign page gets in only
// with the device token. That is how the Psysonic apps call this from their webview.
const CORS: Headers = { 'access-control-allow-origin': '*' };

/** Work files of a download or a restore, with what SQLite puts beside them. */
const TEMP_NAME = /^stats-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.tmp(-journal|-wal|-shm)?$/;

/** Deletes the work files a hub left behind that was stopped in the middle of a download or a restore. */
function removeTempFiles(dataDir: string) {
  try {
    for (const entry of fs.readdirSync(dataDir, { withFileTypes: true })) {
      if (entry.isFile() && TEMP_NAME.test(entry.name)) fs.rmSync(path.join(dataDir, entry.name), { force: true });
    }
  } catch (e) {
    console.warn('[stats] old work files could not be deleted:', (e as Error).message);
  }
}

const reply = (res: Res, status: number, body: unknown) => sendJson(res, status, body, CORS);

/** Writes the request body to a file. Rejects when it is larger than a backup may be. */
function saveBody(req: Req, file: string) {
  let size = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _enc, done) {
      size += chunk.length;
      done(size > MAX_RESTORE_BYTES ? new Error('too_large') : null, chunk);
    },
  });
  return pipeline(req, limit, fs.createWriteStream(file, { mode: 0o600 }));
}

/** Without a data dir there is nowhere to keep listens: the hub then says so instead of forgetting them later. */
export function createStats({ dataDir, auth, apps }: { dataDir: string; auth: ReturnType<typeof createAuth>; apps: ConnectedApps }) {
  const db = dataDir ? openStatsDb(dataDir) : null;
  const backups = db && createBackups({ db, dataDir });
  if (db) removeTempFiles(dataDir);

  const backUpIfDue = () => void backups?.makeIfDue().catch((e) => console.error('[stats] backup failed:', e));
  backUpIfDue();
  setInterval(backUpIfDue, BACKUP_CHECK_MS).unref();

  function status(): StatsStatus {
    if (!db || !backups) return { available: false };
    const plays = Number(db.prepare('SELECT count(*) AS n FROM counted').get()?.n);
    return { available: true, epoch: epochOf(db), plays, backups: backups.list() };
  }

  /** Signed in with the login session (this site's own page) or with the device token. Answers the request if not. */
  function allowed(req: Req, res: Res, bodyType: RegExp): boolean {
    const wait = auth.blockedFor(req);
    if (wait) {
      sendJson(res, 429, { error: 'too_many_failed_attempts' }, { ...CORS, 'retry-after': String(wait) });
      return false;
    }
    const bearer = /^Bearer\s+(.+)$/i.exec(String(req.headers.authorization || ''))?.[1];
    if (bearer ? auth.tokenOk(bearer) : auth.sessionFromReq(req)) {
      if (bearer || req.method === 'GET') return true;
      const same = auth.sameSitePost(req, bodyType); // a cookie travels with cross-site requests
      if (!same.ok) reply(res, same.status, { error: same.status === 415 ? 'wrong_content_type' : 'cross_site_request' });
      return same.ok;
    }
    if (bearer) auth.penalize(req, 9);
    reply(res, 401, { error: 'unauthorized' });
    return false;
  }

  const routes: Record<string, Handler> = {
    'GET status': (_req, res) => reply(res, 200, status()),
  };

  if (db && backups) {
    const tempFile = () => path.join(dataDir, `stats-${crypto.randomUUID()}.tmp`);

    routes['POST plays'] = async (req, res) => {
      const body = await readJson(req, MAX_UPLOAD_BYTES);
      const device = cleanDevice(body.device);
      if (!device || !Array.isArray(body.plays) || body.plays.length > MAX_PLAYS) return reply(res, 400, { error: 'bad_request' });
      const epoch = epochOf(db);
      if (body.epoch !== undefined && body.epoch !== epoch) return reply(res, 409, { error: 'epoch_changed', epoch });
      reply(res, 200, { ok: true, epoch, ...storePlays(db, device, body.plays) } satisfies StatsUploadResult);
    };

    const imports = IMPORT_SOURCES.map((source) => ({ source, ...createImport({ db, apps, source }) }));
    routes['GET import'] = (_req, res) =>
      reply(res, 200, Object.fromEntries(imports.map((i) => [i.source, i.status()])) as unknown as StatsImports);
    for (const { source, steps } of imports) {
      for (const [step, run] of Object.entries(steps)) {
        routes[`POST import/${source}/${step}`] = async (req, res) => {
          const out = run(await readJson(req, MAX_UPLOAD_BYTES));
          reply(res, 'error' in out ? (out.error === 'bad_request' ? 400 : 409) : 200, out);
        };
      }
    }

    routes['GET overview'] = (_req, res, url) => {
      const year = Number(url.searchParams.get('year')) || undefined;
      reply(res, 200, overview(db, { year, device: url.searchParams.get('device') || undefined }));
    };

    routes['GET nerd'] = async (_req, res, url) => reply(res, 200, await nerd(db, url.searchParams.get('device') || undefined));

    routes['GET nerd/report'] = async (_req, res, url) => {
      const name = url.searchParams.get('name') ?? '';
      if (!isNerdReport(name)) return reply(res, 400, { error: 'bad_request' });
      reply(res, 200, await nerdReport(db, name, url.searchParams.get('device') || undefined));
    };

    const forYear = (report: (db: StatsDb, year: number) => unknown): Handler => (_req, res, url) => {
      const year = Number(url.searchParams.get('year'));
      if (!Number.isInteger(year) || year < 1000 || year > 9999) return reply(res, 400, { error: 'bad_request' });
      reply(res, 200, report(db, year));
    };
    routes['GET history/year'] = forYear(historyYear);
    routes['GET history/recap'] = forYear(historyRecap);
    routes['GET history/days'] = (_req, res, url) => reply(res, 200, historyDays(db, Number(url.searchParams.get('limit')) || 30));
    routes['GET history/day'] = (_req, res, url) => reply(res, 200, historyDay(db, url.searchParams.get('date') ?? ''));

    routes['GET backup'] = async (req, res) => {
      const file = tempFile();
      try {
        await backups.copyTo(file);
        res.writeHead(200, {
          ...baseHeaders(req), ...CORS, 'content-type': BACKUP_TYPE, 'cache-control': 'no-store',
          'content-length': fs.statSync(file).size,
        });
        await pipeline(fs.createReadStream(file), res);
      } finally {
        fs.rmSync(file, { force: true });
      }
    };

    // The body is either { "name": a stored backup } or a backup file itself.
    let restoring = false;
    async function restore(res: Res, file: string) {
      restoring = true;
      try {
        const { plays, rejected } = await restoreFrom(db!, file, tempFile());
        console.log(`[stats] restored a backup with ${plays} listens${rejected ? `, ${rejected} could not be used` : ''}`);
        reply(res, 200, { ok: true, plays, rejected } satisfies StatsRestoreResult);
      } catch (e) {
        const reason = (e as Error).message;
        console.warn('[stats] a backup could not be restored:', reason);
        reply(res, 400, { error: reason === NEWER_BACKUP ? NEWER_BACKUP : 'not_a_backup' });
      } finally {
        restoring = false;
      }
    }
    routes['POST restore'] = async (req, res) => {
      const upload = !/^application\/json\b/i.test(String(req.headers['content-type'] || ''));
      const temp = upload ? tempFile() : null;
      try {
        if (temp) await saveBody(req, temp);
        const file = temp ?? backups.fileOf((await readJson(req)).name);
        if (!file) return reply(res, 404, { error: 'no_such_backup' });
        if (restoring) return reply(res, 409, { error: 'restoring' });
        await restore(res, file);
      } finally {
        if (temp) fs.rmSync(temp, { force: true });
      }
    };

    // Everything goes, the hub's own backups too. The epoch stays, so devices do not send their history again.
    routes['POST delete'] = async (req, res) => {
      if ((await readJson(req)).confirm !== true) return reply(res, 400, { error: 'confirm_required' });
      if (restoring) return reply(res, 409, { error: 'restoring' }); // what is deleted now would come back
      db.exec(`BEGIN; ${FORGET_ALL} COMMIT; VACUUM;`);
      backups.removeAll();
      console.log('[stats] all listening data was deleted in the web page');
      reply(res, 200, { ok: true });
    };
  }

  async function handle(req: Req, res: Res, url: URL) {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        ...baseHeaders(req), ...CORS, 'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-allow-headers': 'authorization, content-type', 'access-control-max-age': '600',
      });
      return res.end();
    }
    const name = url.pathname.slice('/stats/'.length);
    const route = routes[`${req.method} ${name}`];
    if (!allowed(req, res, name === 'restore' ? /^application\/(json|vnd\.sqlite3)\b/i : /^application\/json\b/i)) return;
    if (!route) return db ? reply(res, 404, { error: 'not_found' }) : reply(res, 409, { error: 'no_data_dir' });
    try {
      await route(req, res, url);
    } catch (e) {
      const code = (e as Error).message;
      if (code !== 'bad_json' && code !== 'too_large') throw e;
      reply(res, code === 'too_large' ? 413 : 400, { error: code });
    }
  }

  return { handle, close: () => db?.close() };
}
