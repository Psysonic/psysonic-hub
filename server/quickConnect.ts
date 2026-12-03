// Quick Connect: a TV (or any device without a keyboard) signs in with a short code instead of the
// device token. The TV asks for a code, shows it, and polls; someone who is already signed in (the
// web page, or a Psysonic app holding the device token) confirms the code; the next poll hands the
// TV the device token. See docs/PROTOCOL.md "Quick Connect".
import crypto from 'node:crypto';

export const CODE_LENGTH = 6;
export const CODE_TTL_MS = 5 * 60_000;
export const POLL_INTERVAL_S = 2;
const MAX_PENDING = 20; // codes waiting at once, for the whole hub
const MAX_PENDING_PER_IP = 3;

/** The digits of a code as typed: spaces, dashes and other separators are ignored. `null` if it is not a code. */
export function normalizeCode(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > 32) return null;
  const digits = input.replace(/[\s\-–.·]/g, '');
  return new RegExp(`^\\d{${CODE_LENGTH}}$`).test(digits) ? digits : null;
}

/** How a code is shown: two groups of three ("482 913"). */
export const formatCode = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

const hashSecret = (secret: string) => crypto.createHash('sha256').update(secret).digest('hex');

interface Pending {
  code: string;
  name: string;
  ip: string;
  expires: number;
  approved: boolean;
}

export function createQuickConnect({ now = () => Date.now() }: { now?: () => number } = {}) {
  const bySecret = new Map<string, Pending>(); // key: sha256 of the poll secret (lookups do not leak it by timing)
  const byCode = new Map<string, string>(); // code -> secret hash

  function sweep() {
    const t = now();
    for (const [h, p] of bySecret) {
      if (p.expires <= t) {
        bySecret.delete(h);
        byCode.delete(p.code);
      }
    }
  }
  setInterval(sweep, 30_000).unref();

  /** A TV asks for a code. */
  function start(name: unknown, ip: string): { code: string; secret: string; expiresIn: number; interval: number } | { error: string } {
    sweep();
    if (bySecret.size >= MAX_PENDING) return { error: 'too_many_pending' };
    if ([...bySecret.values()].filter((p) => p.ip === ip).length >= MAX_PENDING_PER_IP) return { error: 'too_many_pending' };
    let code: string;
    do code = String(crypto.randomInt(0, 10 ** CODE_LENGTH)).padStart(CODE_LENGTH, '0');
    while (byCode.has(code));
    const secret = crypto.randomBytes(32).toString('hex');
    const h = hashSecret(secret);
    const clean = typeof name === 'string' ? name.trim().slice(0, 40) : '';
    bySecret.set(h, { code, name: clean || 'TV', ip, expires: now() + CODE_TTL_MS, approved: false });
    byCode.set(code, h);
    return { code, secret, expiresIn: CODE_TTL_MS / 1000, interval: POLL_INTERVAL_S };
  }

  /** The TV polls with its secret. An approved code is handed out once, then forgotten. */
  function poll(secret: unknown): 'pending' | 'approved' | 'expired' {
    if (typeof secret !== 'string' || !/^[0-9a-f]{64}$/.test(secret)) return 'expired';
    const h = hashSecret(secret);
    const p = bySecret.get(h);
    if (!p || p.expires <= now()) return 'expired';
    if (!p.approved) return 'pending';
    bySecret.delete(h);
    byCode.delete(p.code);
    return 'approved';
  }

  const find = (code: unknown): Pending | null => {
    const c = normalizeCode(code);
    const h = c && byCode.get(c);
    const p = h ? bySecret.get(h) : undefined;
    return p && p.expires > now() && !p.approved ? p : null;
  };

  return {
    start,
    poll,
    /** Which device a code belongs to, so the person can check it before confirming. */
    check: (code: unknown): { name: string } | null => {
      const p = find(code);
      return p ? { name: p.name } : null;
    },
    /** Confirm a code: the TV's next poll gets the device token. */
    approve: (code: unknown): { name: string } | null => {
      const p = find(code);
      if (!p) return null;
      p.approved = true;
      return { name: p.name };
    },
    /** Forget every waiting code (the device token was regenerated). */
    clear: () => {
      bySecret.clear();
      byCode.clear();
    },
  };
}
