// The web page's login: a user name and a password. HUB_USER/HUB_PASSWORD set it. A password changed in
// the page is kept as a scrypt hash in the data dir and wins over them, until HUB_USER or HUB_PASSWORD
// change: a new HUB_PASSWORD in the .env is how someone who forgot the page's password gets back in.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { ratePassword, userNameOk } from '../shared/passwordRules.ts';
import { sameSecret } from './secretEqual.ts';

export type PasswordSource = 'env' | 'stored' | 'none';

export interface WebPassword {
  /** Where the password that applies comes from ('none': the page signs in with the device token). */
  source(): PasswordSource;
  user(): string;
  /** When it was changed in the page (ISO time), or null. */
  changedAt(): string | null;
  /** True when HUB_PASSWORD applies and looks guessable. */
  weak(): boolean;
  /** False without a data dir: then nothing set in the page could survive a restart. */
  readonly canStore: boolean;
  verify(user: unknown, password: unknown): Promise<boolean>;
  /** Sets a new user name and password (already checked against the rules) and keeps them. */
  set(user: string, password: string): Promise<void>;
}

interface Hash { N: number; r: number; p: number; salt: string; key: string }
interface Stored { v: 1; user: string; hash: Hash; env: Hash | null; changedAt: string }
interface Active { source: Exclude<PasswordSource, 'none'>; user: string; hash: Hash; changedAt: string | null }

const FILE = 'web-password.json';
const KEY_LENGTH = 32;
// OWASP's scrypt setting with the least memory (N=2^14, r=8, p=5): 16 MB per check, so even six checks
// at once stay small on a Raspberry Pi. Kept with each hash, so it can be raised later.
const COST = { N: 2 ** 14, r: 8, p: 5 };
const MAXMEM = 64 * 1024 * 1024;

function derive(secret: string, salt: Buffer, { N, r, p }: Hash | typeof COST): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    crypto.scrypt(secret, salt, KEY_LENGTH, { N, r, p, maxmem: MAXMEM }, (e, key) => (e ? reject(e) : resolve(key))));
}

async function hashOf(secret: string): Promise<Hash> {
  const salt = crypto.randomBytes(16);
  const key = await derive(secret, salt, COST);
  return { ...COST, salt: salt.toString('base64'), key: key.toString('base64') };
}

async function matches(secret: string, hash: Hash): Promise<boolean> {
  const key = await derive(secret, Buffer.from(hash.salt, 'base64'), hash);
  const want = Buffer.from(hash.key, 'base64');
  return key.length === want.length && crypto.timingSafeEqual(key, want);
}

/** HUB_USER + HUB_PASSWORD as they were when the password was changed in the page, to notice a later change. */
const envSecret = (user: string, password: string) => `${user}\n${password}`;

const isHash = (h: unknown): h is Hash => {
  const x = h as Hash;
  return !!x && typeof x === 'object'
    && Number.isInteger(x.N) && x.N >= 2 ** 10 && x.N <= 2 ** 20 && (x.N & (x.N - 1)) === 0
    && Number.isInteger(x.r) && x.r >= 1 && x.r <= 32 && Number.isInteger(x.p) && x.p >= 1 && x.p <= 16
    && typeof x.salt === 'string' && Buffer.from(x.salt, 'base64').length >= 16
    && typeof x.key === 'string' && Buffer.from(x.key, 'base64').length === KEY_LENGTH;
};

/** The kept password, or null when there is none or it is damaged (never trusted then). */
function readStored(file: string, notes: string[]): Stored | null {
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return null; // none kept
  }
  try {
    const s = JSON.parse(raw) as Stored;
    if (s?.v === 1 && userNameOk(s.user) && isHash(s.hash) && (s.env === null || isHash(s.env)) && typeof s.changedAt === 'string') return s;
  } catch {
    /* reported below */
  }
  notes.push(`${file} could not be read, so it is ignored. Set the password again in the web page.`);
  return null;
}

function save(file: string, stored: Stored) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(stored) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** Loads the password that applies; `notes` are worth logging at startup. */
export async function loadWebPassword({ envUser, envPassword, dataDir }: {
  envUser: string; envPassword: string; dataDir: string;
}): Promise<{ password: WebPassword; notes: string[] }> {
  const notes: string[] = [];
  const file = dataDir ? path.join(dataDir, FILE) : '';
  let stored = file ? readStored(file, notes) : null;

  if (stored && envPassword && !(stored.env && await matches(envSecret(envUser, envPassword), stored.env))) {
    fs.rmSync(file, { force: true });
    stored = null;
    notes.push('HUB_USER or HUB_PASSWORD changed, so the password set in the web page no longer applies.');
  }

  let active: Active | null =
    stored ? { source: 'stored', user: stored.user, hash: stored.hash, changedAt: stored.changedAt }
      : envPassword ? { source: 'env', user: envUser, hash: await hashOf(envPassword), changedAt: null }
        : null;
  const envRating = envPassword ? ratePassword(envPassword) : null;
  const envWeak = !!envRating && (envRating.problem !== null || envRating.strength <= 2);

  const password: WebPassword = {
    source: () => active?.source ?? 'none',
    user: () => active?.user ?? '',
    changedAt: () => active?.changedAt ?? null,
    weak: () => active?.source === 'env' && envWeak,
    canStore: !!file,

    async verify(user, pw) {
      if (!active) return false;
      const { user: name, hash } = active;
      // Both parts are always checked, so the time taken does not tell which one was wrong.
      const keyOk = await matches(String(pw ?? ''), hash);
      return sameSecret(user ?? '', name) && keyOk;
    },

    async set(user, pw) {
      if (!file) throw new Error('no_data_dir');
      const next: Stored = {
        v: 1,
        user,
        hash: await hashOf(pw),
        env: envPassword ? await hashOf(envSecret(envUser, envPassword)) : null,
        changedAt: new Date().toISOString(),
      };
      save(file, next);
      active = { source: 'stored', user, hash: next.hash, changedAt: next.changedAt };
    },
  };
  return { password, notes };
}
