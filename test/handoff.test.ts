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
function setup(options: { castRetryMs?: number } = {}) {
  const hub = createHub({ yieldTimeoutMs: YIELD_MS, ...options });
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

// ---- 3. Play pressed on a device itself, while another device plays ----
// Only one device plays at a time. The device that reports `playing` becomes the active one, and the
// device that played before is told to pause (from "hub"). The remote's buttons then reach the new one.
const pausedByHub = (ws: FakeSocket) => {
  const c = last(ws, 'command');
  return c?.action === 'pause' && c.from === 'hub';
};
// the PC plays, Play is pressed on the TV
{
  const { hub, ws, play, dev } = setup();
  play('pc');
  hub.reportState('tv', { trackId: 't9', positionSec: 0, playing: true });
  assert.ok(pausedByHub(ws.pc), 'the PC is told to pause');
  assert.ok(dev('tv').active && !dev('pc').active, 'the TV is the active device');
  assert.equal(last(ws.web, 'state')?.state.trackId, 't9', 'the web page shows what the TV plays');
  ws.pc.inbox.length = 0;
  assert.equal(hub.apiCommand('pause', null).error, undefined);
  assert.equal(last(ws.tv, 'command')?.action, 'pause', 'Pause in the remote reaches the TV');
  assert.equal(last(ws.pc, 'command'), undefined, '… and not the PC');
}
// the same with every kind of player on either side
for (const [a, b] of [['tv', 'pc'], ['android', 'tv'], ['cast', 'tv'], ['tv', 'android']] as const) {
  const { hub, ws, play, dev } = setup();
  play(a);
  hub.reportState(b, { trackId: 't9', positionSec: 0, playing: true });
  assert.ok(pausedByHub(ws[a]), `${a} plays, Play on ${b}: ${a} is told to pause`);
  assert.ok(dev(b).active && !dev(a).active, `${a} plays, Play on ${b}: ${b} is the active device`);
}
// the two use different music servers: each server is a room of its own and plays on its own (test/rooms.test.ts)
{
  const hub = createHub({ yieldTimeoutMs: YIELD_MS });
  const pc = socket();
  const tv = socket();
  hub.join('pc', { ws: pc, name: 'PC', kind: 'desktop', server: ['aaaaaaaa'], groupCapable: true });
  hub.join('tv', { ws: tv, name: 'TV', kind: 'tv', server: ['bbbbbbbb'] });
  hub.reportState('pc', { trackId: 't1', positionSec: 10, playing: true });
  hub.reportState('tv', { trackId: 't9', positionSec: 0, playing: true });
  assert.equal(last(pc, 'command'), undefined, 'another music server: the PC plays on');
  assert.ok(hub.deviceList().every((d) => d.active), 'both are the active device of their room');
}
// a group plays (PC leads, Android follows): Play on the TV ends the group and pauses the PC
{
  const { hub, ws, play, check, dev } = setup();
  play('pc');
  check('android', true);
  hub.reportState('tv', { trackId: 't9', positionSec: 0, playing: true });
  assert.ok(last(ws.android, 'group-stop'), 'the follower stops');
  assert.ok(pausedByHub(ws.pc), 'the leader is told to pause');
  assert.ok(dev('tv').active && !dev('android').follower);
}
// a device that only reports it is idle takes nothing over
{
  const { hub, ws, play, dev } = setup();
  play('pc');
  hub.reportState('tv', { trackId: 't9', positionSec: 0, playing: false });
  assert.equal(last(ws.pc, 'command'), undefined, 'an idle report pauses nobody');
  assert.ok(dev('pc').active && !dev('tv').active);
  assert.equal(last(ws.web, 'state')?.state.trackId, 't1', 'the web page keeps showing the PC');
}
// Play on a third device while a switch is still waiting for the old device: the newest Play wins
{
  const { hub, ws, play, tap, dev } = setup();
  play('pc');
  tap('tv'); // the PC is asked to yield
  hub.reportState('android', { trackId: 't9', positionSec: 0, playing: true });
  assert.ok(pausedByHub(ws.pc), 'the PC is told to pause');
  hub.yielded('pc', true); // the PC answers late
  await wait(YIELD_MS + 30);
  assert.equal(last(ws.tv, 'takeover'), undefined, 'the TV does not start on top of Android');
  assert.ok(dev('android').active, 'Android keeps playing as the active device');
  assert.equal(last(ws.android, 'command'), undefined, 'nobody pauses Android');
  assert.equal(last(ws.web, 'transfer-failed')?.reason, 'started_elsewhere', 'the web page learns why');
  assert.ok(pausedByHub(ws.pc), 'the PC is not told to play again');
  // the web page names the device that plays now: it is already listed as active when the reason arrives
  const failedAt = ws.web.inbox.findIndex((m) => m.t === 'transfer-failed');
  const listed = ws.web.inbox.slice(0, failedAt).reverse().find((m) => m.t === 'devices');
  assert.equal(listed?.devices.find((d: any) => d.active)?.id, 'android');
}
// Play on a third device after the target was handed the queue, while it still loads: the newest Play wins too
{
  const { hub, ws, play, tap, dev } = setup();
  play('pc');
  tap('tv');
  hub.yielded('pc', true);
  assert.ok(last(ws.tv, 'takeover'), 'the TV is handed the queue and starts loading');
  ws.android.inbox.length = 0;
  hub.reportState('android', { trackId: 't9', positionSec: 0, playing: true }); // Play pressed on Android
  assert.ok(pausedByHub(ws.tv), 'the TV is told to pause');
  assert.equal(last(ws.web, 'transfer-failed')?.reason, 'started_elsewhere', 'the web page learns why');
  ws.tv.inbox.length = 0;
  hub.reportState('tv', { trackId: 't1', positionSec: 10, playing: true }); // the TV has loaded and starts anyway
  assert.ok(dev('android').active && !dev('tv').active, 'Android stays the active device');
  assert.equal(last(ws.android, 'command'), undefined, 'nobody pauses Android');
  assert.ok(pausedByHub(ws.tv), 'the TV is told again to pause');
  assert.equal(last(ws.web, 'state')?.state.trackId, 't9', "the web page keeps showing Android's track");
  // a Play the user presses on the TV later is a new one and wins as always
  hub.reportState('tv', { trackId: 't1', positionSec: 12, playing: true });
  assert.ok(dev('tv').active, 'a later Play on the TV makes it active');
  assert.ok(pausedByHub(ws.android), 'and pauses Android');
}
// the target that obeyed the pause does not stay blocked: once the switch window is over, its Play counts
{
  const { hub, ws, play, tap, dev } = setup();
  play('pc');
  tap('tv');
  hub.yielded('pc', true);
  hub.reportState('android', { trackId: 't9', positionSec: 0, playing: true });
  await wait(YIELD_MS + 30);
  hub.reportState('tv', { trackId: 't1', positionSec: 10, playing: true });
  assert.ok(dev('tv').active, 'the TV plays');
  assert.ok(pausedByHub(ws.android), 'Android is told to pause');
}
// a normal switch: the target's first Play after the takeover makes it active, a third device's later Play wins
{
  const { hub, ws, play, tap, dev } = setup();
  play('pc');
  tap('tv');
  hub.yielded('pc', true);
  hub.reportState('tv', { trackId: 't1', positionSec: 10, playing: true });
  assert.ok(dev('tv').active, 'the TV took over');
  assert.equal(last(ws.web, 'transfer-failed'), undefined);
  hub.reportState('android', { trackId: 't9', positionSec: 0, playing: true });
  assert.ok(dev('android').active && pausedByHub(ws.tv), 'Android wins, the TV is paused');
  assert.equal(last(ws.web, 'transfer-failed'), undefined, 'no switch was cancelled');
}
// while it is asked to yield, the old device still reports that it plays: the switch goes ahead
{
  const { hub, ws, play, tap, dev } = setup();
  play('pc');
  tap('tv');
  hub.reportState('pc', { trackId: 't1', positionSec: 11, playing: true });
  hub.yielded('pc', true);
  assert.ok(last(ws.tv, 'takeover'), 'the TV takes over');
  assert.equal(last(ws.web, 'transfer-failed'), undefined);
  assert.ok(dev('tv').active);
}

// ---- Cast: a receiver whose route dropped gets the takeover once more (docs/PROTOCOL.md, "Cast receivers") ----
{
  const RETRY_MS = 40;
  const takeovers = (s: FakeSocket) => s.inbox.filter((m) => m.t === 'takeover');
  /** The PC plays; a tap moves playback to the Cast receiver, the PC hands over at once. */
  const toCast = () => {
    const env = setup({ castRetryMs: RETRY_MS });
    env.play('pc');
    env.tap('cast');
    env.hub.yielded('pc', true);
    assert.equal(takeovers(env.ws.cast).length, 1, 'the receiver is handed the queue');
    return env;
  };

  {
    const { ws } = toCast();
    await wait(RETRY_MS + 30);
    const [first, again] = takeovers(ws.cast);
    assert.ok(again, 'no "playing" from the receiver in time: the same takeover once more');
    assert.deepEqual(again.state, first.state, 'the same queue and position');
    assert.equal(again.from, first.from);
    await wait(RETRY_MS * 2 + 30);
    assert.equal(takeovers(ws.cast).length, 2, 'once only');
  }
  {
    // While the hub waits for the receiver to start it connects, through both tries; then it no longer does.
    const { ws, dev } = toCast();
    assert.equal(dev('cast').connecting, true, 'connecting after the takeover');
    assert.equal(last(ws.web, 'devices')?.devices.find((d: { id: string }) => d.id === 'cast')?.connecting, true);
    await wait(RETRY_MS + 20);
    assert.equal(takeovers(ws.cast).length, 2);
    assert.equal(dev('cast').connecting, true, 'still connecting on the second try');
    await wait(RETRY_MS + 20);
    assert.equal(dev('cast').connecting, undefined, 'the second try did not start either: no longer connecting');
    assert.equal(last(ws.web, 'devices')?.devices.find((d: { id: string }) => d.id === 'cast')?.connecting, undefined);
  }
  {
    const { dev, play } = toCast();
    play('cast');
    assert.equal(dev('cast').connecting, undefined, 'it plays: no longer connecting');
  }
  {
    const { dev, play } = toCast();
    play('android');
    assert.equal(dev('cast').connecting, undefined, 'a newer Play in the room ends the switch at once');
  }
  {
    const { ws, play } = toCast();
    play('cast');
    await wait(RETRY_MS + 30);
    assert.equal(takeovers(ws.cast).length, 1, 'the receiver plays: no second takeover');
  }
  {
    const { ws, play } = toCast();
    play('android');
    await wait(RETRY_MS + 30);
    assert.equal(takeovers(ws.cast).length, 1, 'a newer Play elsewhere (also the casting phone): no second takeover');
  }
  {
    const { ws, tap } = toCast();
    tap('tv');
    await wait(RETRY_MS + 30);
    assert.equal(takeovers(ws.cast).length, 1, 'a newer switch: no second takeover');
  }
  {
    const { hub, ws } = toCast();
    hub.takeoverFailed('cast', 'queue_unavailable');
    await wait(RETRY_MS + 30);
    assert.equal(takeovers(ws.cast).length, 1, 'the receiver said it failed: no second takeover');
  }
  {
    const { hub, ws, play, tap } = setup({ castRetryMs: RETRY_MS });
    play('pc');
    tap('tv');
    hub.yielded('pc', true);
    await wait(RETRY_MS + 30);
    assert.equal(takeovers(ws.tv).length, 1, 'only Cast receivers get a second takeover');
  }
}

console.log('handoff tests passed');
