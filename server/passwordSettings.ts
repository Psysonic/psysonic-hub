// /settings/password: the web login as the Settings page shows it, and changing its password there.
// With a password (password mode) only this site's own page, signed in, may change it, and only with the
// current password; that check counts towards the login lockout. Without one (token mode) the device
// token may set the first user name and password, which switches the page to password mode.
import type http from 'node:http';

import { ratePassword, userNameOk } from '../shared/passwordRules.ts';
import type { createAuth } from './auth.ts';
import { readJson, sendJson } from './http.ts';
import { sameSecret } from './secretEqual.ts';
import type { WebPassword } from './webPassword.ts';

type Req = http.IncomingMessage;
type Res = http.ServerResponse;

export function createPasswordSettings({ auth, password, secrets, onSessionsEnded }: {
  auth: ReturnType<typeof createAuth>;
  password: WebPassword;
  /** The hub's other secrets (device token, API tokens): the password must differ from each. */
  secrets: () => string[];
  /** Called with the login sessions that ended, so their sockets close too. */
  onSessionsEnded: (ids: string[]) => void;
}) {
  const bearerOf = (req: Req) => /^Bearer\s+(.+)$/i.exec(String(req.headers.authorization || ''))?.[1];

  /** Why the new password is refused, or null when it is accepted. */
  function problemOf(next: unknown): string | null {
    if (typeof next !== 'string') return 'password_too_short';
    const { problem } = ratePassword(next);
    if (problem) return `password_${problem}`;
    if (secrets().some((s) => s && sameSecret(s, next))) return 'password_same_as_token';
    return null;
  }

  const info = () => ({
    mode: auth.mode(),
    user: password.user(),
    source: password.source(),
    changedAt: password.changedAt(),
    weak: password.weak(),
    canStore: password.canStore,
  });

  const readBody = async (req: Req, res: Res): Promise<Record<string, unknown> | null> => {
    try {
      return await readJson(req, 2048);
    } catch {
      sendJson(res, 400, { error: 'bad_json' });
      return null;
    }
  };

  /** Password mode: the signed-in page changes it, with the current password. Other pages are signed out. */
  async function change(req: Req, res: Res, sessionId: string | null) {
    if (!sessionId) return sendJson(res, 401, { error: 'unauthorized' });
    const same = auth.sameSitePost(req); // a cookie travels with cross-site requests
    if (!same.ok) return sendJson(res, same.status, { error: same.status === 415 ? 'json_required' : 'cross_site_request' });
    const body = await readBody(req, res);
    if (!body) return;
    // The new password's rules first: a refused one costs no attempt, as the old one is not checked yet.
    const problem = problemOf(body.next);
    if (problem) return sendJson(res, 400, { error: problem });
    if (!password.canStore) return sendJson(res, 409, { error: 'no_data_dir' });

    const out = await auth.checkPassword(password.user(), body.current, req);
    if (!out.ok) {
      return out.retryAfter
        ? sendJson(res, 429, { error: 'too_many_attempts', retryAfter: out.retryAfter }, { 'retry-after': String(out.retryAfter) })
        : sendJson(res, 403, { error: 'wrong_password' });
    }
    await password.set(password.user(), body.next as string);
    const ended = auth.endOtherSessions(sessionId);
    onSessionsEnded(ended);
    console.log(`[hub] the web password was changed in the web page; ${ended.length} other sign-in(s) ended`);
    return sendJson(res, 200, { ok: true, signedOut: ended.length });
  }

  /** Token mode: the page (signed in with the device token) sets the first user name and password. */
  async function setFirst(req: Req, res: Res, byToken: boolean) {
    if (!byToken) return sendJson(res, 401, { error: 'unauthorized' });
    const body = await readBody(req, res);
    if (!body) return;
    if (!userNameOk(body.user)) return sendJson(res, 400, { error: 'bad_user' });
    const problem = problemOf(body.next);
    if (problem) return sendJson(res, 400, { error: problem });
    if (!password.canStore) return sendJson(res, 409, { error: 'no_data_dir' });
    if (auth.mode() !== 'token') return sendJson(res, 409, { error: 'password_already_set' });

    await password.set(body.user.trim(), body.next as string);
    console.log('[hub] a web password was set in the web page; from now on the page asks for it');
    // This page stays signed in, now with a login session like after signing in.
    return sendJson(res, 200, { ok: true, signedOut: 0 }, { 'set-cookie': auth.setCookie(auth.startSession(), req) });
  }

  return async function handle(req: Req, res: Res) {
    if (req.method !== 'GET' && req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' });
    const wait = auth.blockedFor(req);
    if (wait) return sendJson(res, 429, { error: 'too_many_attempts', retryAfter: wait }, { 'retry-after': String(wait) });

    const bearer = bearerOf(req);
    const byToken = !!bearer && auth.tokenOk(bearer);
    if (bearer && !byToken) auth.penalize(req, 9); // a guessed token costs attempts, like a guessed password
    const sessionId = bearer ? null : auth.sessionFromReq(req);
    const passwordMode = auth.mode() === 'password';

    if (req.method === 'GET') {
      const allowed = passwordMode ? !!sessionId : byToken;
      return allowed ? sendJson(res, 200, info()) : sendJson(res, 401, { error: 'unauthorized' });
    }
    return passwordMode ? change(req, res, sessionId) : setFirst(req, res, byToken);
  };
}
