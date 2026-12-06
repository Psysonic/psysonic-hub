// Moving playback between devices from the "Play on" list: a tap moves it, the check box groups.
// Runs the hub core directly with fake sockets, so each step can be checked message by message.
import assert from 'node:assert/strict';

import type { WebSocket } from 'ws';

import { createHub } from '../server/core.ts';

type Msg = { t: string; [k: string]: any };
type FakeSocket = WebSocket & { inbox: Msg[] };
const socket = (): FakeSocket =>
  ({ readyState: 1, inbox: [] as Msg[], send(s: string) { this.inbox.push(JSON.parse(s)); }, close() {} }) as unknown as FakeSocket;
const last = (ws: FakeSocket, t: string) => [...ws.inbox].reverse().find((m) => m.t === t);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const YIELD_MS = 60;

/** A hub with a web remote, a desktop and an Android phone (both group-capable), a Cast receiver and a TV. */
function setup() {
  const hub = createHub({ yieldTimeoutMs: YIELD_MS });
  const ws = { web: socket(), pc: socket(), android: socket(), cast: socket(), tv: socket() };
  hub.join('web', { ws: ws.web, name: 'Browser', kind: 'web', server: [] });
  hub.join('pc', { ws: ws.pc, name: 'PC', kind: 'desktop', server: [], groupCapable: true });
  hub.join('android', { ws: ws.android, name: 'Android', kind: 'phone', server: [], groupCapable: true });
  hub.join('cast', { ws: ws.cast, name: 'Living room', kind: 'phone', server: [], castFrom: 'Android' });
  hub.join('tv', { ws: ws.tv, name: 'TV', kind: 'tv', server: [], groupCapable: true });
  for (const s of Object.values(ws)) s.inbox.length = 0;
  const play = (id: keyof typeof ws, trackId = 't1') => hub.reportState(id, { trackId, positionSec: 10, playing: true });
  const dev = (id: string) => hub.deviceList().find((d) => d.id === id)!;
  /** What the web page does on a tap on a tile / a click on a check box. */
  const tap = (id: string) => hub.transfer(id, 'web');
  const check = (id: string, enabled: boolean) => hub.selectOutput(id, enabled, 'web');
  return { hub, ws, play, dev, tap, check };
}

// ---- 1. a tap moves playback, also away from a group-capable device whose box is checked ----
{
  const { hub, ws, play, tap } = setup();
  play('pc');
  tap('cast');
  assert.equal(last(ws.pc, 'yield')?.to, 'cast', 'PC → Cast: the PC is asked to yield');
  hub.yielded('pc', true);
  assert.ok(last(ws.cast, 'takeover'), 'PC → Cast: the receiver takes over');
}
{
  const { hub, ws, play, tap, dev } = setup();
  play('pc');
  tap('tv');
  hub.yielded('pc', true);
  assert.ok(last(ws.tv, 'takeover'), 'PC → TV');
  hub.reportState('tv', { trackId: 't1', positionSec: 11, playing: true });
  assert.ok(dev('tv').active && !dev('pc').active);
}
{
  const { hub, ws, play, tap, dev } = setup();
  play('cast');
  tap('pc');
  assert.equal(last(ws.cast, 'yield')?.to, 'pc', 'Cast → PC: the receiver is asked to yield');
  hub.yielded('cast', true);
  assert.ok(last(ws.pc, 'takeover'), 'Cast → PC: the PC takes over');
  assert.ok(dev('pc').active);
}
// a group plays (PC leads, Android follows); a tap on another device dissolves it and moves playback
{
  const { hub, ws, play, tap, check, dev } = setup();
  play('pc');
  check('android', true);
  assert.ok(dev('android').follower, 'the group works');
  tap('cast');
  assert.ok(last(ws.android, 'group-stop'), 'the follower stops');
  hub.yielded('pc', true);
  assert.ok(last(ws.cast, 'takeover'), 'group → Cast');
  assert.ok(!dev('android').follower);
}
// a Cast receiver plays on its own: checking the PC's box does not make the PC follow it
{
  const { play, check, dev, ws } = setup();
  play('cast');
  check('pc', true);
  assert.ok(!dev('pc').follower, 'a Cast receiver never leads a group');
  assert.ok(!last(ws.pc, 'takeover'));
}

// ---- 2. a playing device that never answers the yield (fixed case for the apps, see docs/PROTOCOL.md) ----
// The TV plays track "t1" at 10 s and does not answer `yield`. After HUB_YIELD_TIMEOUT_MS the hub sends
// the TV `command pause` (from "hub") and the PC `takeover` with that state; nobody gets `transfer-failed`.
{
  const { hub, ws, play, tap, dev } = setup();
  play('tv');
  tap('pc');
  assert.equal(last(ws.tv, 'yield')?.to, 'pc');
  await wait(YIELD_MS + 30);
  const pause = last(ws.tv, 'command');
  assert.deepEqual({ action: pause?.action, from: pause?.from }, { action: 'pause', from: 'hub' }, 'the silent device is told to pause');
  const takeover = last(ws.pc, 'takeover');
  assert.equal(takeover?.state.trackId, 't1', 'the target starts from the last known state');
  assert.equal(takeover?.state.positionSec, 10);
  assert.equal(takeover?.fresh, false);
  assert.equal(last(ws.web, 'transfer-failed'), undefined, 'a timeout is not a failure');
  assert.ok(dev('pc').active && !dev('tv').active);
  // a late answer changes nothing
  ws.pc.inbox.length = 0;
  hub.yielded('tv', true);
  assert.equal(last(ws.pc, 'takeover'), undefined);
}
// a failed save still cancels: the old device carries on, the target never loads a stale queue
{
  const { hub, ws, play, tap } = setup();
  play('tv');
  tap('pc');
  hub.yielded('tv', false, 'queue_save_failed');
  await wait(YIELD_MS + 30);
  assert.equal(last(ws.web, 'transfer-failed')?.reason, 'queue_save_failed');
  assert.equal(last(ws.tv, 'command')?.action, 'play');
  assert.equal(last(ws.pc, 'takeover'), undefined);
}
// the target cannot load the queue: that is reported
{
  const { hub, ws, play, tap } = setup();
  play('tv');
  tap('pc');
  await wait(YIELD_MS + 30);
  hub.takeoverFailed('pc', 'queue_unavailable');
  assert.equal(last(ws.web, 'transfer-failed')?.reason, 'queue_unavailable');
}

console.log('handoff tests passed');
