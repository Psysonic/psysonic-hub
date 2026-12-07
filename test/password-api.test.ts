// Changing the web password in the page (/settings/password): who may, what is checked, what it ends,
// which password applies after a restart, and the first password in token mode.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import WebSocket from 'ws';

import { body, type TestProc, type TestSocket } from './types.ts';

process.setMaxListeners(40);
const TOKEN = 'device-token-pw-1234567890';
const API = 'api-full-token-pw-abcdefghij';
const USER = 'asra';
const OLD = 'correct-horse-battery';
const NEW = 'Kj7q-Wm2x-Tz9p-Rb4c-Hn6v';
const RESCUE = 'rescue-staple-lantern-42';
const newDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hub-pwapi-'));
const wait = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });

async function startHub(port: number, env: Record<string, string>) {
  const srv = spawn('node', ['server/index.ts'], {
    env: { ...process.env, PORT: String(port), HUB_TOKEN: TOKEN, HUB_USER: '', HUB_PASSWORD: '', HUB_DATA_DIR: '', ...env },
  }) as TestProc;
  process.once('exit', () => srv.kill());
  srv.err = '';
  let out = '';
  srv.stdout.on('data', (d) => (out += d));
  srv.stderr.on('data', (d) => (srv.err += d));
  await new Promise<void>((resolve, reject) => {
    srv.once('exit', (c) => reject(new Error(`the hub stopped (${c}): ${srv.err}`)));
    const check = () => (out.includes('listening') ? resolve() : setTimeout(check, 20));
    check();
  });
  return { srv, out: () => out };
}
const stop = (srv: TestProc) => new Promise((r) => (srv.once('exit', r), srv.kill()));

function client(port: number) {
  const base = `http://127.0.0.1:${port}`;
  const get = (p: string, headers: Record<string, string> = {}) => fetch(base + p, { headers });
  const post = (p: string, data: unknown, headers: Record<string, string> = {}) =>
    fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(data ?? {}) });
  const login = async (user: string, password: string) => {
    const r = await post('/auth/login', { user, password });
    return r.status === 200 ? r.headers.get('set-cookie')!.split(';')[0] : null;
  };
  const socket = (deviceId: string, opts: { cookie?: string; token?: string } = {}) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
      headers: opts.cookie ? { cookie: opts.cookie, origin: base } : {},
    }) as TestSocket;
    ws.inbox = [];
    ws.closeCode = null;
    ws.on('message', (d) => ws.inbox.push(JSON.parse(String(d))));
    ws.on('close', (c) => (ws.closeCode = c));
    ws.on('error', () => {});
    ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', v: 1, token: opts.token ?? null, deviceId, name: deviceId, kind: 'desktop' })));
    return ws;
  };
  return { base, get, post, login, socket };
}
const error = async (r: Response) => (await body(r)).error;

// ======================= password mode: change it in the page =======================
{
  const dir = newDir();
  const file = path.join(dir, 'web-password.json');
  const env = { HUB_USER: USER, HUB_PASSWORD: OLD, HUB_DATA_DIR: dir, API_TOKEN: API };
  const P = 5610;
  let hub = await startHub(P, env);
  const c = client(P);
  assert.doesNotMatch(hub.srv.err, /(HUB_PASSWORD|web password) looks guessable/, 'a passphrase raises no warning');
  const cookieA = (await c.login(USER, OLD))!;
  const cookieB = (await c.login(USER, OLD))!;
  assert.ok(cookieA && cookieB);
  const change = (cookie: string, data: unknown, extra: Record<string, string> = {}) =>
    c.post('/settings/password', data, { cookie, ...extra });

  // ---- who may look ----
  assert.equal((await c.get('/settings/password')).status, 401);
  assert.equal((await c.get('/settings/password', bearer(API))).status, 401, 'never the API token');
  const info = await body(await c.get('/settings/password', { cookie: cookieA }));
  assert.deepEqual(
    { mode: info.mode, user: info.user, source: info.source, canStore: info.canStore, weak: info.weak, changedAt: info.changedAt },
    { mode: 'password', user: USER, source: 'env', canStore: true, weak: false, changedAt: null },
  );

  // ---- who may change it: only this site's own page, signed in ----
  assert.equal((await c.post('/settings/password', { current: OLD, next: NEW })).status, 401, 'not signed in');
  assert.equal((await c.post('/settings/password', { current: OLD, next: NEW }, bearer(TOKEN))).status, 401, 'the device token cannot change the web password');
  assert.equal((await c.post('/settings/password', { current: OLD, next: NEW }, bearer(API))).status, 401, 'an API token cannot either');
  assert.equal((await change(cookieA, { current: OLD, next: NEW }, { 'sec-fetch-site': 'cross-site' })).status, 403, 'no cross-site request');
  const plain = await fetch(`${c.base}/settings/password`, {
    method: 'POST', headers: { cookie: cookieA, 'content-type': 'text/plain' }, body: JSON.stringify({ current: OLD, next: NEW }),
  });
  assert.equal(plain.status, 415, 'no text/plain form post');

  // ---- the new password's rules: refused before the old one is checked, so they cost no attempts ----
  for (let i = 0; i < 6; i++) {
    const r = await change(cookieA, { current: OLD, next: 'short-' + i });
    assert.equal(r.status, 400);
    assert.equal(await error(r), 'password_too_short');
  }
  assert.equal(await error(await change(cookieA, { current: OLD, next: 'Password1234!' })), 'password_too_common');
  assert.equal(await error(await change(cookieA, { current: OLD, next: TOKEN })), 'password_same_as_token');
  assert.equal(await error(await change(cookieA, { current: OLD, next: API })), 'password_same_as_token');
  assert.equal(await error(await change(cookieA, { current: OLD, next: 42 })), 'password_too_short');

  // ---- the old password must be right ----
  const wrong = await change(cookieA, { current: 'not-the-password', next: NEW });
  assert.equal(wrong.status, 403);
  assert.equal(await error(wrong), 'wrong_password');

  // ---- success: this page stays, other pages are signed out, the apps stay connected ----
  const pageA = c.socket('web-pw-a-0001', { cookie: cookieA });
  const pageB = c.socket('web-pw-b-0001', { cookie: cookieB });
  const player = c.socket('dev-pw-p-0001', { token: TOKEN });
  await wait(400);
  assert.ok([pageA, pageB, player].every((ws) => ws.inbox.some((m) => m.t === 'welcome')));

  const ok = await change(cookieA, { current: OLD, next: NEW });
  assert.equal(ok.status, 200);
  assert.deepEqual(await body(ok), { ok: true, signedOut: 1 });
  await wait(300);
  assert.equal((await c.get('/auth/me', { cookie: cookieA })).status, 200, 'the page that changed it stays signed in');
  assert.equal((await c.get('/auth/me', { cookie: cookieB })).status, 401, 'every other page is signed out');
  assert.equal(pageB.closeCode, 4005, "the other page's connection is closed");
  assert.equal(pageA.closeCode, null);
  assert.equal(player.closeCode, null, 'Psysonic apps (device token) are not affected');
  assert.equal(await c.login(USER, OLD), null, 'the old password no longer works');
  const cookieC = (await c.login(USER, NEW))!;
  assert.ok(cookieC, 'the new one does, without a restart');
  const after = await body(await c.get('/settings/password', { cookie: cookieC }));
  assert.equal(after.source, 'stored');
  assert.ok(after.changedAt);
  const raw = fs.readFileSync(file, 'utf8');
  assert.ok(!raw.includes(NEW) && !raw.includes(OLD), 'kept only as a hash');
  [pageA, pageB, player].forEach((ws) => ws.close());

  // ---- guessing the old password locks the address, like wrong logins (one shared budget) ----
  let last: Response | undefined;
  for (let i = 0; i < 5; i++) last = await change(cookieC, { current: 'wrong-guess-' + i, next: RESCUE });
  assert.equal(last!.status, 429, 'the 5th wrong old password locks this address');
  assert.ok((await body(last!)).retryAfter > 0);
  assert.equal((await change(cookieC, { current: NEW, next: RESCUE })).status, 429, 'even the right one, while locked');
  assert.equal((await c.post('/auth/login', { user: USER, password: NEW })).status, 429, 'signing in is locked too');
  await stop(hub.srv);

  // ---- after a restart the page's password still applies (the .env did not change) ----
  hub = await startHub(P, env);
  assert.ok(await c.login(USER, NEW));
  assert.equal(await c.login(USER, OLD), null);
  await stop(hub.srv);

  // ---- forgot it: a new HUB_PASSWORD in the .env wins ----
  hub = await startHub(P, { ...env, HUB_PASSWORD: RESCUE });
  assert.match(hub.out(), /password set in the web page no longer applies/);
  assert.ok(await c.login(USER, RESCUE), 'the new .env password gets back in');
  assert.equal(await c.login(USER, NEW), null, "the page's password is gone");
  assert.equal(fs.existsSync(file), false);
  await stop(hub.srv);
}

// ======================= token mode: set the first password in the page =======================
{
  const dir = newDir();
  const P = 5611;
  let hub = await startHub(P, { HUB_DATA_DIR: dir });
  const c = client(P);
  assert.equal((await body(await c.get('/auth/config'))).mode, 'token');
  assert.equal((await c.get('/settings/password')).status, 401);
  const info = await body(await c.get('/settings/password', bearer(TOKEN)));
  assert.deepEqual(
    { mode: info.mode, user: info.user, source: info.source, canStore: info.canStore },
    { mode: 'token', user: '', source: 'none', canStore: true },
  );

  assert.equal((await c.post('/settings/password', { user: USER, next: NEW })).status, 401);
  assert.equal((await c.post('/settings/password', { user: USER, next: NEW }, bearer('wrong-token-1234567890'))).status, 401);
  assert.equal(await error(await c.post('/settings/password', { user: '', next: NEW }, bearer(TOKEN))), 'bad_user');
  assert.equal(await error(await c.post('/settings/password', { user: USER, next: 'short' }, bearer(TOKEN))), 'password_too_short');
  assert.equal(await error(await c.post('/settings/password', { user: USER, next: TOKEN }, bearer(TOKEN))), 'password_same_as_token');

  const set = await c.post('/settings/password', { user: USER, next: NEW }, bearer(TOKEN));
  assert.equal(set.status, 200);
  const cookie = set.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie, 'the page that set it is signed in right away');
  assert.equal((await c.get('/auth/me', { cookie })).status, 200);
  assert.equal((await body(await c.get('/auth/config'))).mode, 'password', 'from now on the page asks for the password');
  assert.ok(await c.login(USER, NEW));
  assert.equal(
    (await c.post('/settings/password', { user: 'someone', next: RESCUE }, bearer(TOKEN))).status, 401,
    'once there is a password, the device token cannot replace it',
  );
  const player = c.socket('dev-pw-p-0002', { token: TOKEN });
  await wait(300);
  assert.ok(player.inbox.some((m) => m.t === 'welcome'), 'the apps still sign in with the device token');
  player.close();
  await stop(hub.srv);

  hub = await startHub(P, { HUB_DATA_DIR: dir });
  assert.equal((await body(await c.get('/auth/config'))).mode, 'password', 'kept across a restart');
  assert.ok(await c.login(USER, NEW));
  await stop(hub.srv);
}

// ======================= no data dir: nothing to keep it in =======================
{
  const P = 5612;
  const hub = await startHub(P, { HUB_USER: USER, HUB_PASSWORD: OLD });
  const c = client(P);
  const cookie = (await c.login(USER, OLD))!;
  assert.equal((await body(await c.get('/settings/password', { cookie }))).canStore, false);
  const r = await c.post('/settings/password', { current: OLD, next: NEW }, { cookie });
  assert.equal(r.status, 409);
  assert.equal(await error(r), 'no_data_dir');
  assert.ok(await c.login(USER, OLD), 'the .env password still applies');
  await stop(hub.srv);
}

// ======================= a guessable HUB_PASSWORD: warned about, with the new way to fix it =======================
{
  const P = 5613;
  const hub = await startHub(P, { HUB_USER: USER, HUB_PASSWORD: 'hub-admin-pass', HUB_DATA_DIR: newDir() });
  assert.match(hub.srv.err, /\[security\] The web password looks guessable\. Change it in the web page under Settings/);
  assert.doesNotMatch(hub.srv.err, /HUB_PASSWORD looks guessable/);
  const c = client(P);
  const cookie = (await c.login(USER, 'hub-admin-pass'))!;
  assert.equal((await body(await c.get('/settings/password', { cookie }))).weak, true, 'the page can warn too');
  await stop(hub.srv);
}

console.log('password api tests passed');
process.exit(0);
