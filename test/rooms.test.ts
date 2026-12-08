// Rooms: one per music server + account (docs/PROTOCOL.md, "Rooms"). Each room has its own active
// device and state, so devices on different servers play side by side. Runs the hub core directly with
// fake sockets, so every message can be checked.
import assert from 'node:assert/strict';

import type { WebSocket } from 'ws';

import { createHub } from '../server/core.ts';
import { groupRooms } from '../server/rooms.ts';
import { serverKey } from './serverKeyRef.ts';

type Msg = { t: string; [k: string]: any };
type FakeSocket = WebSocket & { inbox: Msg[] };
const socket = (): FakeSocket =>
  ({ readyState: 1, inbox: [] as Msg[], send(s: string) { this.inbox.push(JSON.parse(s)); }, close() {} }) as unknown as FakeSocket;
const last = (ws: FakeSocket, t: string) => [...ws.inbox].reverse().find((m) => m.t === t);
const all = (ws: FakeSocket, t: string) => ws.inbox.filter((m) => m.t === t);

// ---- the documented test value ----
const TOKEN = '0123456789abcdef0123456789abcdef0123456789abcdef';
const KEY = {
  main: await serverKey(TOKEN, 'https://Music.Example.com:4533/navidrome/', ' Alice '),
  lan: await serverKey(TOKEN, 'http://192.0.2.20:4533/navidrome', 'alice'),
  other: await serverKey(TOKEN, 'https://other.example.com/', 'alice'),
};
assert.equal(KEY.main, 'aeb898a40daab0329dcebcc2a3d0fbb27614e59b05750dc805232be20a5ae3d7');
assert.equal(KEY.lan, '5a80d5bd71793e7a0d977d019065172649b89ce32e04b04bd5beb53168af2e23');
assert.equal(KEY.other, '0d955ec0cd18f7035645594292895177c061d8cf8614ed1ee2bc698f7071d426');
const ROOM_A = 'r-5a80d5bd7179';
const ROOM_B = 'r-0d955ec0cd18';

// ---- 1. grouping ----
{
  const rooms = groupRooms([
    { id: 'pc', server: [KEY.main, KEY.lan], serverName: 'Server A' },
    { id: 'tv', server: [KEY.lan] },
    { id: 'phone', server: [KEY.other] },
  ]);
  assert.deepEqual(rooms, [
    { id: ROOM_A, name: 'Server A', members: ['pc', 'tv'] },
    { id: ROOM_B, members: ['phone'] },
  ], 'the documented test value');
}
{
  const named = (phoneName?: string) =>
    groupRooms([
      { id: 'pc', server: [KEY.main], serverName: 'Server A' },
      { id: 'phone', server: [KEY.other], serverName: phoneName },
    ]).map(({ name, n }) => ({ name, n }));
  assert.deepEqual(named('Server A'), [{ name: 'Server A', n: 1 }, { name: 'Server A', n: 2 }], 'two accounts, one name: numbered');
  assert.deepEqual(named(' server a '), [{ name: 'Server A', n: 1 }, { name: ' server a ', n: 2 }], 'case and spaces do not tell names apart');
  assert.deepEqual(named('Server B'), [{ name: 'Server A', n: undefined }, { name: 'Server B', n: undefined }]);
  const unnamed = groupRooms([{ id: 'a', server: [KEY.main] }, { id: 'b', server: [KEY.other] }]);
  assert.deepEqual(unnamed.map((r) => r.n), [1, 2], 'rooms without a name count as one name');
}
{
  // over corners: A and C share no key, but both share one with B
  const rooms = groupRooms([
    { id: 'a', server: ['aaaaaaaa'] },
    { id: 'c', server: ['cccccccc'] },
    { id: 'b', server: ['cccccccc', 'aaaaaaaa'] },
  ]);
  assert.deepEqual(rooms, [{ id: 'r-aaaaaaaa', members: ['a', 'c', 'b'] }]);
  // the name comes from the earliest player that has one
  assert.equal(groupRooms([
    { id: 'a', server: ['aaaaaaaa'] },
    { id: 'b', server: ['aaaaaaaa'], serverName: 'First' },
    { id: 'c', server: ['aaaaaaaa'], serverName: 'Second' },
  ])[0].name, 'First');
}
{
  const keyless = groupRooms([{ id: 'old', server: [] }, { id: 'pc', server: [KEY.main] }, { id: 'old2', server: [] }]);
  assert.deepEqual(keyless.map((r) => [r.id, r.members]), [['r-none', ['old', 'old2']], ['r-aeb898a40daa', ['pc']]], 'players without keys share r-none');
  const off = groupRooms([{ id: 'pc', server: [KEY.main] }, { id: 'phone', server: [KEY.other] }, { id: 'old', server: [] }], false);
  assert.deepEqual(off.map((r) => [r.id, r.members]), [[ROOM_B, ['pc', 'phone', 'old']]], 'server check off: one room');
}

// ---- 2. the hub: PC and TV on one server, the phone on another ----
function setup() {
  const hub = createHub({ yieldTimeoutMs: 60 });
  const ws = { pc: socket(), tv: socket(), phone: socket(), web: socket() };
  hub.join('pc', { ws: ws.pc, name: 'PC', kind: 'desktop', server: [KEY.main, KEY.lan], serverName: 'Server A', groupCapable: true });
  hub.join('tv', { ws: ws.tv, name: 'TV', kind: 'tv', server: [KEY.lan] });
  hub.join('phone', { ws: ws.phone, name: 'Phone', kind: 'phone', server: [KEY.other], groupCapable: true });
  const play = (id: 'pc' | 'tv' | 'phone', trackId: string) => hub.reportState(id, { trackId, positionSec: 0, playing: true });
  const joinWeb = () => hub.join('web', { ws: ws.web, name: 'Browser', kind: 'web', server: [] });
  const clear = () => Object.values(ws).forEach((s) => (s.inbox.length = 0));
  return { hub, ws, play, joinWeb, clear };
}
// what every device learns about the rooms
{
  const { ws } = setup();
  const welcome = ws.tv.inbox.find((m) => m.t === 'welcome')!;
  assert.equal(welcome.room, ROOM_A, 'the TV learns its own room');
  const rooms = last(ws.pc, 'devices')!.rooms;
  assert.deepEqual(rooms, [{ id: ROOM_A, name: 'Server A', active: null }, { id: ROOM_B, active: null }]);
  const devices = last(ws.pc, 'devices')!.devices;
  assert.deepEqual(devices.map((d: Msg) => [d.id, d.room]), [['pc', ROOM_A], ['tv', ROOM_A], ['phone', ROOM_B]]);
}
// each server plays on its own; Play on the TV still pauses the PC (same server)
{
  const { hub, ws, play, clear } = setup();
  play('pc', 'a1');
  clear();
  play('phone', 'b1');
  assert.equal(last(ws.pc, 'command'), undefined, 'Play on another server does not pause the PC');
  const listed = hub.deviceList();
  assert.ok(listed.find((d) => d.id === 'pc')!.active && listed.find((d) => d.id === 'phone')!.active, 'one active device per room');
  assert.deepEqual(last(ws.pc, 'devices')!.rooms.map((r: Msg) => r.active), ['pc', 'phone']);
  play('tv', 'a2');
  assert.deepEqual(last(ws.pc, 'command'), { t: 'command', from: 'hub', action: 'pause', args: null }, 'same server: the PC pauses');
  assert.equal(last(ws.phone, 'command'), undefined, 'the phone plays on');
  assert.deepEqual(last(ws.pc, 'devices')!.rooms.map((r: Msg) => r.active), ['tv', 'phone']);
}
// players get their own room's state, web remotes every room's (with the room)
{
  const { ws, play, joinWeb, clear } = setup();
  joinWeb();
  clear();
  play('phone', 'b1');
  assert.equal(last(ws.pc, 'state'), undefined, 'the PC does not hear another server');
  assert.equal(last(ws.tv, 'state'), undefined);
  assert.deepEqual([last(ws.web, 'state')!.room, last(ws.web, 'state')!.state.trackId], [ROOM_B, 'b1']);
  play('pc', 'a1');
  assert.equal(last(ws.tv, 'state')!.state.trackId, 'a1');
  assert.equal(last(ws.tv, 'state')!.room, ROOM_A);
  assert.equal(all(ws.phone, 'state').length, 0, 'the phone does not hear the PC');
  assert.equal(last(ws.web, 'state')!.room, ROOM_A);
}
// a web remote that connects later gets every room's state; its default room is where playback started last
{
  const { ws, play, joinWeb } = setup();
  play('pc', 'a1');
  play('phone', 'b1');
  joinWeb();
  const welcome = last(ws.web, 'welcome')!;
  assert.equal(welcome.room, ROOM_B, 'a web remote learns the default room');
  assert.deepEqual(Object.keys(welcome.states).sort(), [ROOM_B, ROOM_A].sort());
  assert.equal(welcome.states[ROOM_A].trackId, 'a1');
  assert.equal(welcome.state.trackId, 'b1', 'the default room is the one that started last');
  const pcWelcome = ws.pc.inbox.find((m) => m.t === 'welcome')!;
  assert.equal(pcWelcome.states, undefined, 'players get no other room\'s state');
}
// moving playback stays within a server
{
  const { hub, ws, play } = setup();
  play('pc', 'a1');
  play('phone', 'b1');
  assert.deepEqual(hub.transfer('tv', 'web'), { ok: true });
  assert.equal(last(ws.pc, 'yield')?.to, 'tv', 'the PC hands over to the TV');
  assert.equal(last(ws.phone, 'yield'), undefined, 'the phone is not asked');
  hub.yielded('pc', true);
  assert.equal(last(ws.tv, 'takeover')?.state.trackId, 'a1', 'the TV starts where the PC was');
}
{
  // nothing plays on the phone's server: tapping the phone would move the PC's queue there, which cannot work
  const { hub, ws, play } = setup();
  play('pc', 'a1');
  assert.deepEqual(hub.transfer('phone', 'web'), { error: 'server_mismatch' });
  assert.equal(last(ws.pc, 'yield'), undefined);
}
// groups stay within a server
{
  const { hub, ws, play } = setup();
  hub.join('laptop', { ws: socket(), name: 'Laptop', kind: 'desktop', server: [KEY.main], groupCapable: true });
  play('pc', 'a1');
  hub.selectOutput('phone', true, 'web');
  assert.ok(!hub.deviceList().find((d) => d.id === 'phone')!.follower, 'a phone on another server does not play along');
  hub.selectOutput('laptop', true, 'web');
  assert.ok(hub.deviceList().find((d) => d.id === 'laptop')!.follower, 'a laptop on the same server does');
  play('phone', 'b1');
  assert.ok(hub.deviceList().find((d) => d.id === 'laptop')!.follower, 'Play on another server leaves the group alone');
  assert.equal(last(ws.pc, 'command'), undefined);
}
// renaming or switching the server moves a device between rooms and names
{
  const { hub, ws } = setup();
  hub.setServer('phone', [KEY.other], 'Server A');
  assert.deepEqual(last(ws.pc, 'devices')!.rooms.map((r: Msg) => [r.name, r.n]), [['Server A', 1], ['Server A', 2]]);
  hub.setServer('phone', [KEY.main], 'Server A');
  assert.deepEqual(last(ws.pc, 'devices')!.rooms.map((r: Msg) => r.id), [ROOM_A], 'signed in to the PC\'s account: one room');
}
// a player sees active devices and queues of its own room only (an app that does not know rooms takes the
// first active device for its own player); the room list and the web page still show every room
{
  const { hub, ws, play, joinWeb, clear } = setup();
  joinWeb();
  play('phone', 'b1');
  const phoneActive = (s: FakeSocket) => last(s, 'devices')!.devices.find((d: Msg) => d.id === 'phone').active;
  assert.equal(phoneActive(ws.phone), true, 'the phone sees itself active');
  assert.equal(phoneActive(ws.pc), false, 'the PC on another server does not see the phone as active');
  assert.equal(phoneActive(ws.web), true, 'the web page sees every room');
  assert.equal(last(ws.pc, 'devices')!.rooms.find((r: Msg) => r.id === ROOM_B).active, 'phone', 'the room list still names it');
  clear();
  const queue = (trackId: string) => ({ index: 0, offset: 0, total: 1, tracks: [{ id: trackId, title: trackId }] });
  hub.reportQueue('phone', queue('b1'));
  assert.equal(last(ws.pc, 'queue'), undefined, 'no queue from another server');
  assert.equal(last(ws.tv, 'queue'), undefined);
  assert.equal(last(ws.web, 'queue')?.from, 'phone', 'the web page gets it');
  hub.reportQueue('tv', queue('a1'));
  assert.equal(last(ws.pc, 'queue')?.from, 'tv', 'a queue from the own room arrives');
  const laptop = socket();
  hub.join('laptop', { ws: laptop, name: 'Laptop', kind: 'desktop', server: [KEY.lan] });
  const welcome = laptop.inbox.find((m) => m.t === 'welcome')!;
  assert.deepEqual(Object.keys(welcome.queues), ['tv'], 'a player that joins gets the queues of its room only');
  assert.equal(welcome.devices.find((d: Msg) => d.id === 'phone').active, false);
  assert.equal(hub.deviceList().find((d) => d.id === 'phone')!.active, true, 'the REST API still sees every room');
}
// switching to a server the user gave no name: `server` without serverName means no name, the old one goes
{
  const { hub, ws } = setup();
  hub.setServer('pc', [KEY.other]);
  // the PC's new room comes first (it holds the earliest player); two rooms without a name are numbered
  const unnamed = [{ id: ROOM_B, n: 1, active: null }, { id: ROOM_A, n: 2, active: null }];
  assert.deepEqual(last(ws.pc, 'devices')!.rooms, unnamed, 'neither room is named');
  hub.setServer('pc', [KEY.main, KEY.lan], 'Server A');
  assert.equal(last(ws.pc, 'devices')!.rooms.find((r: Msg) => r.id === ROOM_A).name, 'Server A', 'back on its server: named again');
}
// a device that leaves and comes back finds its room as it was
{
  const { hub, ws, play } = setup();
  play('phone', 'b1');
  hub.leave('phone', ws.phone);
  const back = socket();
  hub.join('phone', { ws: back, name: 'Phone', kind: 'phone', server: [KEY.other] });
  const welcome = back.inbox.find((m) => m.t === 'welcome')!;
  assert.equal(welcome.state?.trackId, 'b1', 'its room\'s last state');
  assert.equal(welcome.state?.playing, false, 'stopped when it left');
}
// the REST state: the default room, or the one asked for
{
  const { hub, play } = setup();
  play('pc', 'a1');
  play('phone', 'b1');
  assert.equal(hub.snapshot().track?.id, 'b1', 'the room that started last');
  assert.equal(hub.snapshot('', ROOM_A).track?.id, 'a1');
  assert.equal(hub.snapshot('', ROOM_A).active_device?.id, 'pc');
  assert.equal(hub.snapshot().room, ROOM_B);
  assert.deepEqual(hub.snapshot().rooms.map((r: { id: string }) => r.id), [ROOM_A, ROOM_B]);
  assert.equal(hub.anyPlayer(ROOM_A), 'pc', 'artwork for a room comes from a player of that room');
  assert.equal(hub.anyPlayer(ROOM_B), 'phone');
}
// names are cut and cleaned; the address or user name never comes from the hub
{
  const hub = createHub();
  const pc = socket();
  hub.join('pc', { ws: pc, name: 'PC', kind: 'desktop', server: [KEY.main], serverName: `  Living\u0000 room ${'x'.repeat(60)}` });
  const name = last(pc, 'devices')!.rooms[0].name as string;
  assert.ok(name.startsWith('Living room'), name);
  assert.ok(name.length <= 40);
  hub.join('tv', { ws: socket(), name: 'TV', kind: 'tv', server: [KEY.lan], serverName: 42 });
  assert.equal(last(pc, 'devices')!.rooms[1].name, undefined, 'only text counts as a name');
}

console.log('room tests passed');
