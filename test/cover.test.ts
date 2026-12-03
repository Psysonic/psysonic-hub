// The current track's cover when the playing device did not upload one (hub restart, reconnect mid-track),
// and that a short drop of the playing device does not cost the uploaded cover.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

import WebSocket from 'ws';

import type { TestProc, TestSocket } from './types.ts';

const TOKEN = 'test-token-cover-1234567890';
const PORT = 5592;
const srv = spawn('node', ['server/index.ts'], { env: { ...process.env, HUB_TOKEN: TOKEN, PORT: String(PORT), HUB_DATA_DIR: '' } }) as TestProc;
process.once('exit', () => srv.kill());
await new Promise((r) => srv.stdout.once('data', r));

const base = `http://127.0.0.1:${PORT}`;
const auth = { authorization: `Bearer ${TOKEN}` };
const wait = (ms = 150) => new Promise((r) => setTimeout(r, ms));
const send = (ws, m) => ws.send(JSON.stringify(m));
const connect = (deviceId, kind) =>
  new Promise<TestSocket>((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`) as TestSocket;
    ws.inbox = [];
    ws.on('message', (d) => ws.inbox.push(JSON.parse(String(d))));
    ws.once('error', reject);
    ws.once('open', () => {
      ws.closed = new Promise((r) => ws.once('close', r));
      send(ws, { t: 'hello', v: 1, token: TOKEN, deviceId, name: deviceId, kind });
      resolve(ws);
    });
  });
const cover = (track) => fetch(`${base}/api/cover?track=${track}`, { headers: auth });
const state = async () => (await (await fetch(`${base}/api/state`, { headers: auth })).json()) as { track: { cover_url: string | null } };

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 3)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 7)]);

try {
  // the phone answers art requests: "al-ok" has art, "al-none" has none, "al-slow" never answers
  const phone = await connect('phone-cv01', 'phone');
  const asked: string[] = [];
  phone.on('message', (d) => {
    const m = JSON.parse(String(d));
    if (m.t !== 'art-request') return;
    asked.push(m.coverArt);
    if (m.coverArt === 'al-ok') send(phone, { t: 'art', rid: m.rid, mime: 'image/jpeg', data: JPEG.toString('base64') });
    if (m.coverArt === 'al-none') send(phone, { t: 'art', rid: m.rid });
  });
  await wait();

  // ---- A: no upload (the hub just restarted), so the cover comes from the library ----
  send(phone, { t: 'state', state: { trackId: 'song-1', title: 'One', coverArt: 'al-ok', positionSec: 30, playing: true } });
  await wait();
  const viaArt = await cover('song-1');
  assert.equal(viaArt.status, 200);
  assert.equal(viaArt.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(Buffer.from(await viaArt.arrayBuffer()), JPEG);
  assert.deepEqual(asked, ['al-ok']);
  assert.equal((await cover('song-1')).status, 200);
  assert.deepEqual(asked, ['al-ok'], 'the image is cached');
  assert.match((await state()).track.cover_url, /\/api\/cover\?track=song-1&v=/);
  assert.equal((await cover('other-track')).status, 404, 'only for the current track');

  // an uploaded cover wins over the library
  send(phone, { t: 'cover', trackId: 'song-1', mime: 'image/png', data: PNG.toString('base64') });
  await wait();
  assert.deepEqual(Buffer.from(await (await cover('song-1')).arrayBuffer()), PNG);

  // the player has no art: 404 at once, and it is not asked again right away
  send(phone, { t: 'state', state: { trackId: 'song-2', title: 'Two', coverArt: 'al-none', positionSec: 0, playing: true } });
  await wait();
  assert.equal((await cover('song-2')).status, 404);
  assert.equal((await cover('song-2')).status, 404);
  assert.equal(asked.filter((a) => a === 'al-none').length, 1);

  // the player does not answer: 404 after a short wait, the page is not held up
  send(phone, { t: 'state', state: { trackId: 'song-3', title: 'Three', coverArt: 'al-slow', positionSec: 0, playing: true } });
  await wait();
  const t0 = Date.now();
  assert.equal((await cover('song-3')).status, 404);
  assert.ok(Date.now() - t0 < 4500, `answered after ${Date.now() - t0} ms`);

  // no cover art id and no upload: 404 without asking anyone, and no cover_url
  send(phone, { t: 'state', state: { trackId: 'song-4', title: 'Four', positionSec: 0, playing: true } });
  await wait();
  const n = asked.length;
  assert.equal((await cover('song-4')).status, 404);
  assert.equal(asked.length, n);
  assert.equal((await state()).track.cover_url, null);

  // ---- B: the phone drops for a moment while an idle desktop reports another track ----
  send(phone, { t: 'state', state: { trackId: 'song-5', title: 'Five', positionSec: 0, playing: true } });
  await wait();
  send(phone, { t: 'cover', trackId: 'song-5', mime: 'image/png', data: PNG.toString('base64') });
  await wait();
  assert.equal((await cover('song-5')).status, 200);
  const desk = await connect('desk-cv01', 'desktop');
  await wait();
  phone.close();
  await phone.closed;
  await wait();
  send(desk, { t: 'state', state: { trackId: 'desk-track', title: 'Idle', positionSec: 10, playing: false } });
  await wait();
  const back = await connect('phone-cv01', 'phone');
  await wait();
  send(back, { t: 'state', state: { trackId: 'song-5', title: 'Five', positionSec: 40, playing: true } });
  await wait();
  const kept = await cover('song-5');
  assert.equal(kept.status, 200, 'the cover survives the reconnect');
  assert.deepEqual(Buffer.from(await kept.arrayBuffer()), PNG);

  // the playing device moving on still drops it
  send(back, { t: 'state', state: { trackId: 'song-6', title: 'Six', positionSec: 0, playing: true } });
  await wait();
  assert.equal((await cover('song-5')).status, 404);
  assert.equal((await cover('')).status, 404);

  for (const ws of [desk, back]) ws.close();
  console.log('cover tests passed');
} finally {
  srv.kill();
}
process.exit(0);
