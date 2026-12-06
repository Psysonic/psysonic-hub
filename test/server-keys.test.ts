// Server keys: the documented derivation (docs/PROTOCOL.md, "Server keys") and the test vector the
// Psysonic apps check against. The hub itself only compares the keys; this pins the format.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

import WebSocket from 'ws';

import { serverKey } from './serverKeyRef.ts';
import type { TestProc, TestSocket } from './types.ts';

// ---- the test vector (also in docs/PROTOCOL.md) ----
const VECTOR = {
  token: '0123456789abcdef0123456789abcdef0123456789abcdef',
  url: 'https://Music.Example.com:4533/navidrome/',
  user: ' Alice ',
  key: 'aeb898a40daab0329dcebcc2a3d0fbb27614e59b05750dc805232be20a5ae3d7',
};
assert.equal(await serverKey(VECTOR.token, VECTOR.url, VECTOR.user), VECTOR.key, 'documented test vector');
// normalization: same server + account in another spelling gives the same key
assert.equal(await serverKey(VECTOR.token, 'https://music.example.com:4533/navidrome', 'alice'), VECTOR.key);
// another hub (token) gives another key for the same server + account
assert.notEqual(await serverKey(`${VECTOR.token}x`, VECTOR.url, VECTOR.user), VECTOR.key);

// ---- the hub keeps a full-length key and compares it ----
const TOKEN = 'test-token-1234567890';
const PORT = 5594;
const srv = spawn('node', ['server/index.ts'], { env: { ...process.env, HUB_TOKEN: TOKEN, PORT: String(PORT) } }) as TestProc;
process.once('exit', () => srv.kill());
await new Promise((r) => srv.stdout.once('data', r));

const connect = (deviceId: string, server: string[]) =>
  new Promise<TestSocket>((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`) as TestSocket;
    ws.inbox = [];
    ws.on('message', (d) => ws.inbox.push(JSON.parse(String(d))));
    ws.once('error', reject);
    ws.once('open', () => {
      ws.send(JSON.stringify({ t: 'hello', v: 1, token: TOKEN, deviceId, name: deviceId, kind: 'desktop', server }));
      resolve(ws);
    });
  });
const wait = (ms = 150) => new Promise((r) => setTimeout(r, ms));
const last = (ws: TestSocket, t: string) => [...ws.inbox].reverse().find((m) => m.t === t);

const mine = await serverKey(TOKEN, 'https://music.example.com', 'alice');
const other = await serverKey(TOKEN, 'https://other.example.com', 'alice');
const a = await connect('desk-0001', [mine]);
const b = await connect('lap-00001', [mine]);
const c = await connect('work-0001', [other]);
await wait();
const list = last(c, 'devices').devices;
assert.deepEqual(list.find((d) => d.id === 'desk-0001').server, [mine], 'the 64-character key is kept as sent');

a.send(JSON.stringify({ t: 'transfer', to: 'work-0001', fresh: true }));
await wait();
assert.equal(last(a, 'transfer-failed')?.reason, 'server_mismatch', 'different server: refused');

a.inbox.length = 0;
a.send(JSON.stringify({ t: 'transfer', to: 'lap-00001', fresh: true }));
await wait();
assert.equal(last(a, 'transfer-failed'), undefined, 'same server: allowed');
assert.equal(last(b, 'takeover')?.from, 'desk-0001');

for (const ws of [a, b, c]) ws.close();
srv.kill();
console.log('server key tests passed');
