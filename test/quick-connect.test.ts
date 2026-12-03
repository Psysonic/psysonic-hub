// Tests for TV devices, the volume lock on phones and TVs, and Quick Connect (sign in with a code).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

import WebSocket from 'ws';

import { CODE_TTL_MS, createQuickConnect, formatCode, normalizeCode } from '../server/quickConnect.ts';
import { body, type TestProc, type TestSocket } from './types.ts';

// ---- the code format (fixed test values, see docs/PROTOCOL.md "Quick Connect") ----
assert.equal(normalizeCode(' 482-913 '), '482913');
assert.equal(normalizeCode('482 913'), '482913');
assert.equal(normalizeCode('482913'), '482913');
assert.equal(normalizeCode('48291'), null);
assert.equal(normalizeCode('4829134'), null);
assert.equal(normalizeCode('48a913'), null);
assert.equal(normalizeCode(482913), null);
assert.equal(formatCode('482913'), '482 913');

// ---- codes expire, are handed out once, and are unique ----
{
  let t = 0;
  const qc = createQuickConnect({ now: () => t });
  const a = qc.start('Living room TV', '10.0.0.1');
  assert.ok(!('error' in a));
  assert.match(a.code, /^\d{6}$/);
  assert.match(a.secret, /^[0-9a-f]{64}$/);
  assert.equal(a.expiresIn, 300);
  assert.equal(qc.poll(a.secret), 'pending');
  assert.deepEqual(qc.check(formatCode(a.code)), { name: 'Living room TV' });
  assert.deepEqual(qc.approve(a.code), { name: 'Living room TV' });
  assert.equal(qc.check(a.code), null, 'an approved code cannot be approved again');
  assert.equal(qc.poll(a.secret), 'approved');
  assert.equal(qc.poll(a.secret), 'expired', 'the token is handed out only once');

  const b = qc.start('', '10.0.0.1');
  assert.ok(!('error' in b));
  assert.deepEqual(qc.check(b.code), { name: 'TV' });
  t += CODE_TTL_MS;
  assert.equal(qc.check(b.code), null);
  assert.equal(qc.poll(b.secret), 'expired');

  // at most three waiting codes per address
  for (let i = 0; i < 3; i++) assert.ok(!('error' in qc.start('TV', '10.0.0.2')));
  assert.deepEqual(qc.start('TV', '10.0.0.2'), { error: 'too_many_pending' });
  assert.equal(qc.poll('nope'), 'expired');
}

// ================= a real hub =================
const TOKEN = 'device-token-qc-1234567890';
const USER = 'admin';
const PASS = 'correct-horse-battery';
const PORT = 5594;
const srv = spawn('node', ['server/index.ts'], {
  env: { ...process.env, PORT: String(PORT), HUB_TOKEN: TOKEN, HUB_DATA_DIR: '', HUB_USER: USER, HUB_PASSWORD: PASS, API_TOKEN: 'api-full-token-qc-abcdefgh' },
}) as TestProc;
process.once('exit', () => srv.kill());
await new Promise((r) => srv.stdout.once('data', r));

const base = `http://127.0.0.1:${PORT}`;
const post = (path, data, headers = {}) =>
  fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(data ?? {}) });
const wait = (ms = 150) => new Promise((r) => setTimeout(r, ms));
const last = (ws, t) => [...ws.inbox].reverse().find((m) => m.t === t);
const connect = (deviceId, name, kind, extra = {}) => {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`) as TestSocket;
  ws.inbox = [];
  ws.on('message', (d) => ws.inbox.push(JSON.parse(String(d))));
  ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', v: 1, token: TOKEN, deviceId, name, kind, ...extra })));
  return ws;
};

try {
  // ---- a TV joins as kind "tv"; phones and TVs report fixedVolume ----
  const desk = connect('desk-qc01', 'Desktop', 'desktop');
  const tv = connect('tv-qc0001', 'Living room TV', 'tv');
  const phone = connect('phone-qc01', 'Phone', 'phone');
  const castRx = connect('cast-qc01', 'Speaker', 'phone', { castFrom: 'Phone' });
  await wait(300);
  const list = last(desk, 'devices').devices;
  const dev = (id) => list.find((d) => d.id === id);
  assert.equal(dev('tv-qc0001').kind, 'tv');
  assert.equal(dev('tv-qc0001').fixedVolume, true);
  assert.equal(dev('phone-qc01').fixedVolume, true);
  assert.equal(dev('desk-qc01').fixedVolume, undefined);
  assert.equal(dev('cast-qc01').fixedVolume, undefined, 'a Cast receiver sets the receiver volume');

  // ---- volume commands to phones and TVs are dropped, others pass ----
  desk.send(JSON.stringify({ t: 'command', to: 'tv-qc0001', action: 'volume', args: { volume: 0.2 } }));
  desk.send(JSON.stringify({ t: 'command', to: 'phone-qc01', action: 'volume', args: { volume: 0.2 } }));
  desk.send(JSON.stringify({ t: 'command', to: 'tv-qc0001', action: 'pause' }));
  desk.send(JSON.stringify({ t: 'command', to: 'cast-qc01', action: 'volume', args: { volume: 0.4 } }));
  tv.send(JSON.stringify({ t: 'command', to: 'desk-qc01', action: 'volume', args: { volume: 0.3 } }));
  await wait();
  assert.equal(tv.inbox.filter((m) => m.t === 'command' && m.action === 'volume').length, 0);
  assert.equal(phone.inbox.filter((m) => m.t === 'command' && m.action === 'volume').length, 0);
  assert.equal(last(tv, 'command').action, 'pause');
  assert.equal(last(castRx, 'command').args.volume, 0.4);
  assert.equal(last(desk, 'command').args.volume, 0.3);

  // REST: 409 volume_on_device
  const api = { authorization: 'Bearer api-full-token-qc-abcdefgh' };
  const volTv = await post('/api/volume', { device: 'tv-qc0001', volume: 0.5 }, api);
  assert.equal(volTv.status, 409);
  assert.equal((await body(volTv)).error, 'volume_on_device');
  assert.equal((await post('/api/volume', { device: 'desk-qc01', volume: 0.5 }, api)).status, 200);

  // ---- Quick Connect over HTTP ----
  const start = await post('/quick-connect/start', { name: 'Bedroom TV' }, { origin: 'tauri://localhost' });
  assert.equal(start.status, 200);
  assert.equal(start.headers.get('access-control-allow-origin'), '*');
  const { code, secret, interval } = await body(start);
  assert.equal(interval, 2);
  assert.deepEqual(await body(await post('/quick-connect/poll', { secret })), { status: 'pending' });

  // confirming needs to be signed in
  assert.equal((await post('/quick-connect/check', { code })).status, 401);
  assert.equal((await post('/quick-connect/approve', { code }, { authorization: 'Bearer wrong-token-123' })).status, 401);
  // the device token works
  assert.deepEqual(await body(await post('/quick-connect/check', { code: formatCode(code) }, { authorization: `Bearer ${TOKEN}` })), { name: 'Bedroom TV' });
  // the web login session works, from this site only
  const login = await post('/auth/login', { user: USER, password: PASS });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await post('/quick-connect/approve', { code }, { cookie, origin: 'http://evil.example' })).status, 403);
  const wrong = await post('/quick-connect/approve', { code: code === '000000' ? '000001' : '000000' }, { cookie });
  assert.equal(wrong.status, 404);
  assert.equal((await body(wrong)).error, 'invalid_code');
  const approved = await post('/quick-connect/approve', { code }, { cookie, origin: base });
  assert.deepEqual(await body(approved), { ok: true, name: 'Bedroom TV' });

  // the TV's next poll gets the device token, once
  assert.deepEqual(await body(await post('/quick-connect/poll', { secret })), { status: 'approved', token: TOKEN });
  const again = await post('/quick-connect/poll', { secret });
  assert.equal(again.status, 404);
  assert.deepEqual(await body(again), { status: 'expired' });

  // preflight for the TV app, nothing for unknown steps or GET
  const pre = await fetch(`${base}/quick-connect/start`, { method: 'OPTIONS' });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), '*');
  assert.equal((await post('/quick-connect/nope', {})).status, 404);

  // ---- the Psysonic apps confirm from their webview (another origin) with the device token ----
  for (const step of ['check', 'approve']) {
    const p = await fetch(`${base}/quick-connect/${step}`, {
      method: 'OPTIONS',
      headers: { origin: 'http://tauri.localhost', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization, content-type' },
    });
    assert.equal(p.status, 204);
    assert.equal(p.headers.get('access-control-allow-origin'), '*');
    assert.match(p.headers.get('access-control-allow-headers'), /authorization/);
    assert.match(p.headers.get('access-control-allow-methods'), /POST/);
    assert.equal(p.headers.get('access-control-allow-credentials'), null, 'never with credentials');
  }
  const app = await body(await post('/quick-connect/start', { name: 'Kitchen TV' }));
  const fromApp = { origin: 'http://tauri.localhost', authorization: `Bearer ${TOKEN}` };
  const appCheck = await post('/quick-connect/check', { code: app.code }, fromApp);
  assert.equal(appCheck.status, 200);
  assert.equal(appCheck.headers.get('access-control-allow-origin'), '*');
  assert.deepEqual(await body(appCheck), { name: 'Kitchen TV' });
  const appApprove = await post('/quick-connect/approve', { code: app.code }, { ...fromApp, origin: 'tauri://localhost' });
  assert.deepEqual(await body(appApprove), { ok: true, name: 'Kitchen TV' });
  assert.equal(appApprove.headers.get('access-control-allow-credentials'), null);
  assert.deepEqual(await body(await post('/quick-connect/poll', { secret: app.secret })), { status: 'approved', token: TOKEN });

  // the login cookie from another origin is still turned away
  const other = await body(await post('/quick-connect/start', { name: 'Hall TV' }));
  const foreign = await post('/quick-connect/approve', { code: other.code }, { cookie, origin: 'http://tauri.localhost' });
  assert.equal(foreign.status, 403);
  assert.equal(foreign.headers.get('access-control-allow-credentials'), null);
  assert.deepEqual(await body(await post('/quick-connect/poll', { secret: other.secret })), { status: 'pending' });
  assert.equal((await fetch(`${base}/quick-connect/start`)).status, 405);

  for (const ws of [desk, tv, phone, castRx]) ws.close();
  console.log('quick connect tests passed');
} finally {
  srv.kill();
}
process.exit(0);
