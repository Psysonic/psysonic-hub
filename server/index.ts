// psysonic-hub: optional self-hosted realtime hub (Spotify Connect style).
// Relays state + commands between a user's own devices. Never touches audio and
// never talks to your music server. See README.md and docs/.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { type WebSocket, WebSocketServer } from 'ws';

import { createApi } from './api.ts';
import { createAuth } from './auth.ts';
import { loadConfig } from './config.ts';
import { createHub, PROTOCOL } from './core.ts';
import { baseHeaders, BRAND_CSP, readJson, sendJson, setSecureCheck } from './http.ts';
import { createLibrary } from './library.ts';
import { createPasswordSettings } from './passwordSettings.ts';
import { createQuickConnect } from './quickConnect.ts';
import { loadStaticFiles } from './static.ts';
import { createStats } from './stats/routes.ts';
import { createDeviceToken } from './tokens.ts';
import { createUpdateCheck } from './updateCheck.ts';
import { runningVersion } from './version.ts';
import { loadWebPassword } from './webPassword.ts';

const { cfg, errors, warnings } = loadConfig();
if (errors.length) {
  for (const e of errors) console.error(e);
  process.exit(1);
}
for (const w of warnings) console.warn(`[security] ${w}`);

const deviceToken = createDeviceToken({ envToken: cfg.token, dataDir: cfg.dataDir });
if (deviceToken.fresh) {
  // Shown once, so the first sign-in is possible; afterwards it is on the web page under Settings.
  console.log(`Generated a device token for the Psysonic apps (also shown in the web page's Settings): ${deviceToken.get()}`);
  if (!cfg.dataDir) console.warn('[hub] HUB_DATA_DIR is not set: this token changes on every restart.');
}

// The web login: HUB_USER/HUB_PASSWORD, or a password changed in the web page (kept in the data dir).
const { password: webPassword, notes: passwordNotes } = await loadWebPassword({
  envUser: cfg.user, envPassword: cfg.password, dataDir: cfg.dataDir,
});
for (const note of passwordNotes) console.log(`[hub] ${note}`);
if (webPassword.weak()) {
  console.warn(`[security] The web password looks guessable. ${webPassword.canStore
    ? 'Change it in the web page under Settings.' : 'Change HUB_PASSWORD (or set HUB_DATA_DIR to change it in the web page).'}`);
}

const auth = createAuth(cfg, deviceToken.get, webPassword);
setSecureCheck(auth.isSecure);
const hub = createHub({
  dataDir: cfg.dataDir, maxDevices: cfg.maxDevices, serverCheck: cfg.serverCheck, yieldTimeoutMs: cfg.yieldTimeoutMs,
});

process.on('unhandledRejection', (e) => console.error('unhandled rejection:', e));
const library = createLibrary({ hub });
const api = createApi({ hub, library, auth, cfg, baseHeaders });
const quick = createQuickConnect();
const stats = createStats({
  dataDir: cfg.dataDir,
  auth,
  apps: { ask: hub.broadcast, isConnected: hub.isConnected, hasPlayHistory: hub.hasPlayHistory },
});
const passwordSettings = createPasswordSettings({
  auth,
  password: webPassword,
  secrets: () => [deviceToken.get(), cfg.apiToken, cfg.apiTokenReadonly],
  onSessionsEnded: (ids) => closeSessionSockets(ids),
});

// The running version (the release workflow sets it in package.json; a release image adds its tag), shown in the
// web page's footer.
const VERSION = runningVersion(
  process.env.HUB_IMAGE_VERSION,
  JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version,
);

// The update notice: a look at GitHub at most once a day, a notice in the web page (HUB_UPDATE_CHECK=off: never).
createUpdateCheck({
  current: VERSION,
  enabled: cfg.updateCheck,
  onFound: (info) => {
    console.log(`[hub] Version ${info.version} is available (running ${info.current}): ${info.url}`);
    hub.setUpdate(info);
  },
}).start();

const HELLO_TIMEOUT_MS = 5000;
const PING_MS = 30000;

// ---- static files: fixed routes only (no filesystem path ever comes from a request) ----
/** A connection, plus what the server tracks about it. */
type Conn = WebSocket & { isAlive?: boolean; sessionId?: string; byToken?: boolean };

// The web remote, built by `npm run build` into web/dist.
const WEB_DIST = fileURLToPath(new URL('../web/dist', import.meta.url));
if (!fs.existsSync(path.join(WEB_DIST, 'index.html'))) {
  console.error(`The web remote is not built (${WEB_DIST} is missing): run "npm run build" first.`);
  process.exit(1);
}
const WEB = loadStaticFiles(WEB_DIST);
const MANIFEST = JSON.stringify({
  id: '/', name: 'Psysonic Hub', short_name: 'Psysonic Hub', description: 'Control Psysonic on your devices',
  start_url: '/', scope: '/', display: 'standalone', orientation: 'portrait',
  background_color: '#1e1e2e', theme_color: '#181825',
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/icon.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
    { src: '/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
});
// the logo and icons in ./public (each can be replaced with your own file)
const BRAND: Record<string, string> = Object.fromEntries([
  ['/logo.svg', 'image/svg+xml'],
  ...['icon', 'icon-192', 'icon-maskable', 'icon-maskable-192', 'apple-touch-icon', 'favicon-32', 'favicon-16'].map((n) => [`/${n}.png`, 'image/png']),
]);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://hub');
  const route = url.pathname;
  try {
    const file = req.method === 'GET' ? WEB.get(route) : undefined;
    if (file) {
      res.writeHead(200, {
        ...baseHeaders(req), 'content-type': file.type, 'cache-control': file.cache,
        ...(route === '/' ? { 'cross-origin-opener-policy': 'same-origin' } : {}),
      });
      return res.end(file.body);
    }
    if (req.method === 'GET' && BRAND[route]) {
      return fs.readFile(new URL(`../public${route}`, import.meta.url), (err, data) => {
        if (err) return res.writeHead(404, baseHeaders(req)).end();
        // Sandboxed: even a hostile SVG dropped into ./public could not run script from this origin.
        res.writeHead(200, { ...baseHeaders(req), 'content-security-policy': BRAND_CSP, 'content-type': BRAND[route], 'cache-control': 'public, max-age=3600' });
        res.end(data);
      });
    }
    if (req.method === 'GET' && route === '/manifest.webmanifest') {
      res.writeHead(200, { ...baseHeaders(req), 'content-type': 'application/manifest+json' });
      return res.end(MANIFEST);
    }
    if (req.method === 'GET' && route === '/health') return sendJson(res, 200, { ok: true, protocol: PROTOCOL, version: VERSION });

    // ---- web login ----
    if (route === '/auth/config' && req.method === 'GET') return sendJson(res, 200, { mode: auth.mode() });
    if (route === '/auth/me' && req.method === 'GET') {
      return auth.sessionFromReq(req) ? sendJson(res, 200, { ok: true }) : sendJson(res, 401, { error: 'unauthorized' });
    }
    // ---- settings: the device token (signed-in page only, never the read-only API token) ----
    if (route === '/settings/token') return handleTokenSettings(req, res);
    // ---- settings: the web login's password (see passwordSettings.ts) ----
    if (route === '/settings/password') return await passwordSettings(req, res);

    if (route.startsWith('/auth/') && req.method === 'POST') {
      // Only this site's own page may sign in or out (no cross-site form posts).
      const same = auth.sameSitePost(req);
      if (!same.ok) return sendJson(res, same.status, { error: same.status === 415 ? 'json_required' : 'cross_site_request' });
    }
    if (route === '/auth/login' && req.method === 'POST') {
      if (auth.mode() !== 'password') return sendJson(res, 404, { error: 'login_disabled' });
      let body;
      try { body = await readJson(req, 2048); } catch { return sendJson(res, 400, { error: 'bad_json' }); }
      const out = await auth.login(body.user, body.password, req);
      if (!out.ok) {
        console.warn(`[auth] failed login from ${auth.clientIp(req)}`);
        return out.retryAfter
          ? sendJson(res, 429, { error: 'too_many_attempts', retryAfter: out.retryAfter }, { 'retry-after': String(out.retryAfter) })
          : sendJson(res, 401, { error: 'invalid_credentials' });
      }
      return sendJson(res, 200, { ok: true }, { 'set-cookie': auth.setCookie(out.id, req) });
    }
    if (route === '/auth/logout' && req.method === 'POST') {
      const sid = auth.logout(req);
      if (sid) closeSessionSockets([sid]);
      return sendJson(res, 200, { ok: true }, { 'set-cookie': auth.clearCookie(req) });
    }

    if (route.startsWith('/quick-connect/')) return await handleQuickConnect(req, res, route);
    if (route.startsWith('/stats/')) return await stats.handle(req, res, url);
    if (await api.handle(req, res, url)) return;
    res.writeHead(404, baseHeaders(req)).end();
  } catch (e) {
    console.error('request failed:', e);
    if (!res.headersSent) res.writeHead(500, baseHeaders(req));
    res.end();
  }
});

/**
 * GET: the device token and whether it can be regenerated. POST: regenerate it; every device that
 * signed in with the old token is disconnected. Allowed for the web login session or the device token
 * itself (token mode), never for the API tokens.
 */
function handleTokenSettings(req: http.IncomingMessage, res: http.ServerResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' });
  const wait = auth.blockedFor(req);
  if (wait) return sendJson(res, 429, { error: 'too_many_failed_attempts' }, { 'retry-after': String(wait) });
  const bearer = /^Bearer\s+(.+)$/i.exec(String(req.headers.authorization || ''))?.[1];
  const bySession = !bearer && !!auth.sessionFromReq(req);
  if (!bySession && !(bearer && auth.tokenOk(bearer))) {
    if (bearer) auth.penalize(req, 9);
    return sendJson(res, 401, { error: 'unauthorized' });
  }
  if (req.method === 'GET') {
    return sendJson(res, 200, { token: deviceToken.get(), source: deviceToken.source });
  }
  if (bySession) {
    // A cookie travels with cross-site requests: only this site's own page may regenerate.
    const same = auth.sameSitePost(req);
    if (!same.ok) return sendJson(res, same.status, { error: same.status === 415 ? 'json_required' : 'cross_site_request' });
  }
  if (deviceToken.source === 'env') return sendJson(res, 409, { error: 'token_from_env' });
  const token = deviceToken.regenerate();
  quick.clear(); // a code confirmed for the old token must not hand out the new one
  for (const c of wss.clients as Set<Conn>) if (c.byToken) c.close(4005, 'token changed');
  console.log('[hub] the device token was regenerated; devices using the old one were disconnected');
  return sendJson(res, 200, { token, source: deviceToken.source });
}

/**
 * Quick Connect (docs/PROTOCOL.md): `start` and `poll` are for the device that signs in (no credentials, so
 * any origin may call them); `check` and `approve` need the web login session or the device token.
 * Every step allows any origin, but never with credentials: a browser then sends no cookie cross-site,
 * so a foreign page gets in only with the device token. That is how the Psysonic apps call check and
 * approve from their webview. The cookie session stays same-site (sameSitePost below).
 */
const QC_STEPS = ['start', 'poll', 'check', 'approve'];
const QC_CORS: Record<string, string> = { 'access-control-allow-origin': '*' };
async function handleQuickConnect(req: http.IncomingMessage, res: http.ServerResponse, route: string) {
  const step = route.slice('/quick-connect/'.length);
  if (!QC_STEPS.includes(step)) return sendJson(res, 404, { error: 'not_found' });
  const open = step === 'start' || step === 'poll';
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      ...baseHeaders(req), ...QC_CORS,
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': open ? 'content-type' : 'authorization, content-type',
      'access-control-max-age': '600',
    });
    return res.end();
  }
  const extra = QC_CORS;
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' }, { ...extra, allow: 'POST' });
  const wait = auth.blockedFor(req);
  if (wait) return sendJson(res, 429, { error: 'too_many_failed_attempts' }, { ...extra, 'retry-after': String(wait) });
  if (!open) {
    const bearer = /^Bearer\s+(.+)$/i.exec(String(req.headers.authorization || ''))?.[1];
    const bySession = !bearer && !!auth.sessionFromReq(req);
    if (!bySession && !(bearer && auth.tokenOk(bearer))) {
      if (bearer) auth.penalize(req, 9);
      return sendJson(res, 401, { error: 'unauthorized' }, extra);
    }
    if (bySession) {
      const same = auth.sameSitePost(req); // a cookie travels with cross-site requests
      if (!same.ok) return sendJson(res, same.status, { error: same.status === 415 ? 'json_required' : 'cross_site_request' }, extra);
    }
  }
  let body;
  try { body = await readJson(req, 1024); } catch { return sendJson(res, 400, { error: 'bad_json' }, extra); }

  if (step === 'start') {
    const out = quick.start(body.name, auth.clientIp(req));
    return 'error' in out ? sendJson(res, 429, out, extra) : sendJson(res, 200, out, extra);
  }
  if (step === 'poll') {
    const status = quick.poll(body.secret);
    if (status === 'expired') return sendJson(res, 404, { status }, extra);
    return sendJson(res, 200, status === 'approved' ? { status, token: deviceToken.get() } : { status }, extra);
  }
  const found = step === 'check' ? quick.check(body.code) : quick.approve(body.code);
  if (!found) {
    auth.penalize(req, 9); // ten wrong codes in a row lock this address out, like wrong passwords
    return sendJson(res, 404, { error: 'invalid_code' }, extra);
  }
  if (step === 'approve') console.log(`[hub] Quick Connect: "${found.name}" was signed in`);
  return sendJson(res, 200, step === 'approve' ? { ok: true, ...found } : found, extra);
}

// Slow-loris protection: a request must arrive promptly, idle connections are dropped.
server.headersTimeout = 10_000;
server.requestTimeout = 15_000;
server.keepAliveTimeout = 5_000;
server.maxHeadersCount = 64;

// ---- WebSocket: the apps (HUB_TOKEN) and the web page (login session) ----
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 2 * 1024 * 1024 }); // room for a cover image

const connsByIp = new Map();
const MSG_BURST = 100;
const MSG_PER_MS = 0.03; // sustained 30 messages per second per connection

wss.on('connection', (ws, req) => {
  const ip = auth.clientIp(req);
  if (auth.blockedFor(req)) return ws.close(4011, 'rate limited');
  if (wss.clients.size > cfg.maxConnections || (connsByIp.get(ip) ?? 0) >= cfg.maxConnectionsPerIp) {
    return ws.close(4010, 'too many connections');
  }
  connsByIp.set(ip, (connsByIp.get(ip) ?? 0) + 1);
  ws.on('close', () => {
    const n = (connsByIp.get(ip) ?? 1) - 1;
    if (n <= 0) connsByIp.delete(ip); else connsByIp.set(ip, n);
  });

  // A connection that floods us gets cut off (a cover image costs as much as ten ordinary messages).
  const conn = ws as Conn;
  let budget = MSG_BURST;
  let refilled = Date.now();
  const spend = (cost: number) => {
    const now = Date.now();
    budget = Math.min(MSG_BURST, budget + (now - refilled) * MSG_PER_MS);
    refilled = now;
    if (budget < cost) return false;
    budget -= cost;
    return true;
  };

  // A browser session counts only for this site's own pages (cross-site WebSocket hijacking guard).
  const sessionId = auth.mode() === 'password' ? auth.sessionFromReq(req) : null;
  const sessionOk = !!sessionId && auth.originOk(req);
  let id: string | null = null;
  let remoteOnly = false; // web remotes can control devices but are not players
  conn.isAlive = true;
  ws.on('pong', () => (conn.isAlive = true));

  const helloTimer = setTimeout(() => ws.close(4001, 'hello timeout'), HELLO_TIMEOUT_MS);

  ws.on('message', (raw) => {
    if (!spend(1)) return ws.close(4012, 'rate limited');
    let m: Record<string, unknown>;
    try { m = JSON.parse(raw.toString()); } catch { return ws.close(4002, 'bad json'); }
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'cover' && !spend(9)) return ws.close(4012, 'rate limited');
    if ((m.t === 'queue' || m.t === 'art' || m.t === 'browse-result') && !spend(2)) return ws.close(4012, 'rate limited');

    // ---- handshake ----
    if (!id) {
      if (m.t !== 'hello') return ws.close(4003, 'hello first');
      if (m.v !== PROTOCOL) return ws.close(4004, 'unsupported protocol');
      const byToken = auth.tokenOk(m.token);
      if (!byToken && !sessionOk) {
        auth.penalize(req, 9); // guessing the token or a session costs attempts, like guessing a password
        return ws.close(4005, 'unauthorized');
      }
      if (typeof m.deviceId !== 'string' || !/^[\w-]{4,64}$/.test(m.deviceId)) return ws.close(4006, 'bad deviceId');
      const kind = !byToken ? 'web' : m.kind; // a session login is always a web remote
      const joined = hub.join(m.deviceId, { ws, name: m.name, kind, castFrom: m.castFrom, castId: m.castId, groupCapable: m.groupCapable === true, server: m.server, serverName: m.serverName, playHistory: m.playHistory === true });
      if (joined.error) return ws.close(4007, joined.error);
      clearTimeout(helloTimer);
      id = m.deviceId;
      remoteOnly = kind === 'web';
      if (!byToken && sessionId) conn.sessionId = sessionId; // tied to the login session: ends when it ends
      conn.byToken = byToken; // signed in with the device token: ends when the token is regenerated
      return;
    }

    try {
      switch (m.t) {
        case 'state': // players only
          if (remoteOnly || !m.state || typeof m.state !== 'object') return;
          return hub.reportState(id, m.state);
        case 'cast-ended':
          return hub.castEnded(id);
        case 'group-output':
          if (typeof m.enabled === 'boolean') hub.selectOutput(String(m.to), m.enabled, id);
          return;
        case 'command':
          return void hub.command(m.to as string, m.action, m.args, id);
        case 'transfer': {
          const out = hub.transfer(m.to as string, id, m.fresh === true);
          if (out.error) hub.send(ws, { t: 'transfer-failed', to: m.to, reason: out.error });
          return;
        }
        case 'yielded': // players only; ok:false = the queue could not be saved
          if (remoteOnly) return;
          return hub.yielded(id, m.ok !== false, typeof m.reason === 'string' ? m.reason.slice(0, 40) : undefined);
        case 'takeover-failed':
          return remoteOnly ? undefined : hub.takeoverFailed(id, m.reason);
        case 'server': // the user switched music server/account on this device
          return remoteOnly ? undefined : hub.setServer(id, m.server, m.serverName, m.playHistory === true);
        case 'queue-changed': // only to devices that share this device's music server + account
          return remoteOnly ? undefined : hub.relayToCompatible(id, { t: 'queue-changed', from: id });
        case 'cover':
          return remoteOnly ? undefined : void hub.setCover(id, m);
        case 'queue': // players only: a window of their queue
          return remoteOnly ? undefined : void hub.reportQueue(id, m.queue);
        case 'browse': // anyone: look something up in the library of a player
          return void library.browse(id, typeof m.to === 'string' ? m.to : null, m.rid, m.req);
        case 'browse-result':
          return remoteOnly ? undefined : void library.browseResult(id, m.rid, m.result, m.error);
        case 'art':
          return remoteOnly ? undefined : void library.artReceived(id, m);
        case 'settings': {
          if (remoteOnly) return;
          const cat = hub.updateSettings(m, ws);
          return cat ? hub.relaySettings(cat, hub.sharedSettings[cat], id) : undefined;
        }
        case 'sync-config':
          return void hub.setSyncConfig(m.category, m.enabled);
        case 'ping':
          return hub.send(ws, { t: 'pong' });
      }
    } catch (e) {
      // One malformed message must never take the whole hub down.
      console.error('message handler failed:', e);
    }
  });

  ws.on('close', () => {
    clearTimeout(helloTimer);
    if (id && hub.leave(id, ws)) library.deviceLeft(id);
  });
  ws.on('error', () => {});
});

/** Signing out (or a password change) also ends those pages' open WebSockets; a socket must not outlive its session. */
function closeSessionSockets(ids: string[]) {
  const ended = new Set(ids);
  for (const c of wss.clients as Set<Conn>) if (c.sessionId && ended.has(c.sessionId)) c.close(4005, 'signed out');
}

// Drop dead connections (phones losing signal etc.)
setInterval(() => {
  for (const ws of wss.clients as Set<Conn>) {
    if (ws.sessionId && !auth.sessionActive(ws.sessionId)) { ws.close(4005, 'session ended'); continue; }
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, PING_MS).unref();

// Stop cleanly on `docker stop` / Ctrl+C.
function shutdown(signal: string) {
  console.log(`${signal}: shutting down`);
  for (const c of wss.clients) c.close(1001, 'server stopping');
  server.close(() => {
    stats.close();
    process.exit(0);
  });
  server.closeAllConnections?.();
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

server.listen(cfg.port, cfg.bind, () => {
  const apiOn = cfg.apiToken || cfg.apiTokenReadonly ? 'tokens set' : 'no tokens (session only)';
  console.log(`psysonic-hub listening on :${cfg.port} (protocol v${PROTOCOL}, web login: ${auth.mode()}, api: ${apiOn})`);
});
