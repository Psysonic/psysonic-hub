// The one-time import of a listening history from Last.fm or Navidrome. The hub talks to neither: it asks the
// connected Psysonic apps, one that is signed in there claims the job and sends the history, newest entries first. The
// entries are stored aside ('…-pending') and count only after the user has seen what was found and said yes.
import crypto from 'node:crypto';

import type { StatsImport, StatsImportProblem, StatsImportSource } from '../../shared/stats.ts';
import { cleanServerKeys } from '../core.ts';
import { inTransaction, type StatsDb } from './database.ts';
import { cleanDevice, IMPORT_DEVICES, matchAgain, removeImport, takeIn } from './plays.ts';

/** The connected Psysonic apps, as far as the import needs them. */
export interface ConnectedApps {
  /** Sends a message to everything connected; whoever does not know it ignores it. */
  ask: (msg: unknown) => void;
  isConnected: (deviceId: string) => boolean;
  /** Is an app connected whose music server hands out its listening history? */
  hasPlayHistory: () => boolean;
}

const CLAIM_MS = 10_000;
/** Longer than a player keeps trying when the source does not answer. */
const SILENCE_MS = 3 * 60_000;
const MAX_ENTRIES = 500;
const PROBLEMS: readonly StatsImportProblem[] = ['sign_in', 'source_down'];

type Body = Record<string, unknown>;
type Answer = { ok: true; before?: number | null } | { error: 'import_gone' | 'not_now' | 'bad_request' };

/** What outlives a restart; the entries themselves are in `plays`. */
interface Stored {
  user: string;
  /** The music server the account belongs to (docs/PROTOCOL.md "Server keys"); empty for a service there is only one of. */
  serverKeys: string[];
  device: string;
  complete: boolean;
  /** Entries nothing can be done with. */
  rejected: number;
  /** Entries in the whole history, as far as the source said. */
  total?: number;
}
/** The check that is running now. Every start gets a new id, so a player still busy with an older one stops. */
interface Run {
  id: string;
  heardAt: number;
  deviceId?: string;
  /** Entries that were here before this run went on. */
  before: number;
  /** The rejected entries of this run, each once: a player sends a page again when the answer was lost. */
  rejected: Set<string>;
  rejectedBefore: number;
}

/** The same user name on another music server is another account. A server can have several addresses, one is enough. */
const sameAccount = (job: Stored, user: string, serverKeys: string[]) =>
  job.user === user && (job.serverKeys.length ? job.serverKeys.some((k) => serverKeys.includes(k)) : !serverKeys.length);

/**
 * The app names an entry by its time and by the names as the source spells them. That text can be long, so the hub keeps
 * a short form. The same entry gets the same id whoever sends it: an import that is started again doubles nothing.
 */
const shortId = ({ id }: Body) =>
  typeof id === 'string' && id ? crypto.createHash('sha256').update(id).digest('hex').slice(0, 32) : undefined;

export function createImport(
  { db, apps, source, now = Date.now }: { db: StatsDb; apps: ConnectedApps; source: StatsImportSource; now?: () => number },
) {
  const pendingSource = `${source}-pending` as const;
  const device = IMPORT_DEVICES[source];
  const metaKey = `import-${source}`;
  let run: Run | null = null;
  let problem: StatsImportProblem | undefined;

  const stored = (): Stored | null => {
    const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(metaKey);
    return row ? (JSON.parse(String(row.value)) as Stored) : null;
  };
  const store = (s: Stored) =>
    void db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(metaKey, JSON.stringify(s));
  const forgetJob = () => void db.prepare('DELETE FROM meta WHERE key = ?').run(metaKey);
  const entries = (of: typeof source | typeof pendingSource) =>
    db.prepare('SELECT count(*) AS found, count(dup_of) AS known, min(started_at) AS oldest FROM plays WHERE source = ?')
      .get(of) as unknown as { found: number; known: number; oldest: number | null };

  function dropPending() {
    db.prepare('DELETE FROM plays WHERE source = ?').run(pendingSource);
    forgetJob();
    db.prepare('DELETE FROM devices WHERE id = ? AND NOT EXISTS (SELECT 1 FROM plays WHERE source = ?)').run(device.id, source);
  }

  function stop(why?: StatsImportProblem) {
    run = null;
    problem = why;
  }

  function status(): StatsImport {
    if (run && !run.deviceId && now() - run.heardAt > CLAIM_MS) stop('no_player');
    const job = stored();
    const pending = entries(pendingSource);
    if (job?.complete) return { state: 'ready', user: job.user, device: job.device, found: pending.found, known: pending.known, rejected: job.rejected };
    if (job || run) {
      const running = !!run && (!run.deviceId || (apps.isConnected(run.deviceId) && now() - run.heardAt < SILENCE_MS));
      return {
        state: 'checking', running, problem, user: job?.user, device: job?.device, received: pending.found,
        total: job?.total === undefined ? undefined : Math.max(pending.found, job.total),
      };
    }
    const taken = entries(source);
    if (!taken.found) return { state: 'idle', problem, available: source === 'lastfm' || apps.hasPlayHistory() };
    const { day } = db.prepare('SELECT day FROM plays WHERE source = ? ORDER BY started_at LIMIT 1').get(source)!;
    return { state: 'done', taken: taken.found - taken.known, oldestDay: String(day) };
  }

  /** The running check a player's request belongs to, or null when it was stopped or started anew. */
  const claimed = (id: unknown) => (run?.id === id && run?.deviceId && stored()?.complete === false ? run : null);

  const steps: Record<string, (body: Body) => Answer> = {
    /** The page: look for a player, or go on after an interruption. */
    start() {
      const { state } = status();
      if (state === 'ready' || state === 'done') return { error: 'not_now' };
      stop();
      run = { id: crypto.randomUUID(), heardAt: now(), before: 0, rejected: new Set(), rejectedBefore: 0 };
      apps.ask({ t: 'stats-import', id: run.id, source });
      return { ok: true };
    },

    /** The page: stop, and forget what was found. */
    cancel() {
      stop();
      inTransaction(db, dropPending);
      return { ok: true };
    },

    /** The page: the user's yes. */
    apply() {
      if (status().state !== 'ready') return { error: 'not_now' };
      inTransaction(db, () => {
        db.prepare('UPDATE plays SET source = ? WHERE source = ?').run(source, pendingSource);
        forgetJob();
        matchAgain(db, true); // the other history, if it waits for its yes
      });
      stop();
      return { ok: true };
    },

    /** The page: take an import back. The listens of the devices stay as they are. */
    remove() {
      if (status().state !== 'done') return { error: 'not_now' };
      inTransaction(db, () => {
        removeImport(db, source);
        dropPending();
      });
      return { ok: true };
    },

    /** A player: "I can do it". The first one gets the job and learns up to where the history is already here. */
    claim({ id, device: rawDevice, user, serverKeys: rawKeys }) {
      const app = cleanDevice(rawDevice);
      if (!app || typeof user !== 'string' || !user || user.length > 200) return { error: 'bad_request' };
      if (run?.id !== id || !run || run.deviceId) return { error: 'import_gone' };
      const serverKeys = cleanServerKeys(rawKeys);
      const earlier = stored();
      const job = earlier && sameAccount(earlier, user, serverKeys) ? earlier : null;
      const rejected = job?.rejected ?? 0;
      inTransaction(db, () => {
        if (earlier && !job) dropPending(); // another account: what is here does not belong to it
        store({ user, serverKeys, device: app.name, complete: false, rejected, total: job?.total });
      });
      const { found, oldest } = entries(pendingSource);
      run = { ...run, deviceId: app.id, heardAt: now(), before: found, rejectedBefore: rejected };
      return { ok: true, before: oldest };
    },

    /** A player: the next entries, and with `last` the end of the history. */
    plays({ id, plays, total, last }) {
      const current = claimed(id);
      if (!current) return { error: 'import_gone' };
      if (!Array.isArray(plays) || plays.length > MAX_ENTRIES) return { error: 'bad_request' };
      const job = stored()!;
      inTransaction(db, () => {
        const named = plays.map((p: unknown) => ({ ...(p as Body), id: shortId((p ?? {}) as Body) }));
        takeIn(db, device, pendingSource, named, now(), (p) => current.rejected.add(String((p as Body).id)));
        // the source counts from where this run went on
        const whole = typeof total === 'number' && total >= 0 ? current.before + total : job.total;
        store({ ...job, complete: last === true, total: whole, rejected: current.rejectedBefore + current.rejected.size });
      });
      current.heardAt = now();
      if (last === true) stop();
      return { ok: true };
    },

    /** A player: the source failed for good. What is here stays, so the check can go on later. */
    failed({ id, reason }) {
      if (!claimed(id)) return { error: 'import_gone' };
      stop(PROBLEMS.find((p) => p === reason) ?? 'source_down');
      return { ok: true };
    },
  };

  return { status, steps };
}
