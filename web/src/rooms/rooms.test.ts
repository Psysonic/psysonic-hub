import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';

import type { Device, RelayedState, RoomInfo } from '../types.ts';
import { roomLabel } from './roomLabel.ts';
import { roomStateUpdate } from './roomStateUpdate.ts';
import { roomsUpdate } from './roomsUpdate.ts';
import { inShownRoom, shownRoom } from './shownRoom.ts';
import { shownState } from './shownState.ts';

// The test value of docs/PROTOCOL.md, "Rooms": PC and TV share server A, the phone uses another server.
const A = 'r-5a80d5bd7179';
const B = 'r-0d955ec0cd18';
const device = (id: string, room: string, active = false): Device => ({
  id,
  name: id,
  kind: 'desktop',
  active,
  server: [],
  room,
});
const devices = [device('pc', A, true), device('tv', A), device('phone', B, true)];
const rooms: RoomInfo[] = [
  { id: A, name: 'Server A', active: 'pc' },
  { id: B, active: 'phone' },
];
const state = (from: string, playing: boolean, trackId = 't'): RelayedState => ({ from, ts: 1, playing, trackId });
const t = ((key: string, values?: Record<string, unknown>) =>
  values ? `${key} ${JSON.stringify(values)}` : key) as unknown as TFunction;

describe('shownRoom', () => {
  it('shows the picked room, else the default room, else the first', () => {
    expect(shownRoom({ rooms, view: B, defaultRoom: A })).toBe(B);
    expect(shownRoom({ rooms, view: null, defaultRoom: B })).toBe(B);
    expect(shownRoom({ rooms, view: 'r-gone', defaultRoom: 'r-gone' })).toBe(A);
    expect(shownRoom({ rooms: [], view: B, defaultRoom: B })).toBeUndefined();
  });

  it('reaches only the devices of the shown room', () => {
    const s = { rooms, view: B, defaultRoom: A };
    expect(devices.filter((d) => inShownRoom(s, d)).map((d) => d.id)).toEqual(['phone']);
    // no rooms listed: every device counts
    expect(devices.filter((d) => inShownRoom({ rooms: [], view: null, defaultRoom: null }, d))).toHaveLength(3);
  });
});

describe('shownState', () => {
  const roomStates = {
    [A]: { state: state('pc', true, 'a1'), at: 5 },
    [B]: { state: state('phone', true, 'b1'), at: 7 },
  };

  it('is the state of the shown room', () => {
    expect(shownState({ rooms, view: B, defaultRoom: A, roomStates })).toEqual({
      state: roomStates[B].state,
      stateAt: 7,
    });

    expect(shownState({ rooms, view: null, defaultRoom: A, roomStates })).toEqual({
      state: roomStates[A].state,
      stateAt: 5,
    });
  });

  it('is empty for a room nothing was reported in, and left alone when no room is listed', () => {
    expect(shownState({ rooms, view: B, defaultRoom: A, roomStates: {} })).toEqual({ state: null, stateAt: 0 });
    expect(shownState({ rooms: [], view: null, defaultRoom: null, roomStates })).toEqual({});
  });
});

describe('roomStateUpdate', () => {
  it("keeps each room's state and makes the room where playback starts the default room", () => {
    const prev = { roomStates: { [A]: { state: state('pc', true), at: 1 } }, defaultRoom: A };
    const next = roomStateUpdate(prev, B, state('phone', true), 9);
    expect(next.roomStates[B]).toEqual({ state: state('phone', true), at: 9 });
    expect(next.roomStates[A]).toBe(prev.roomStates[A]);
    expect(next.defaultRoom).toBe(B);
  });

  it('a device that only goes on playing, or pauses, does not change the default room', () => {
    const prev = {
      roomStates: { [A]: { state: state('pc', true), at: 1 }, [B]: { state: state('phone', true), at: 1 } },
      defaultRoom: B,
    };
    expect(roomStateUpdate(prev, A, state('pc', true), 2).defaultRoom).toBe(B);
    expect(roomStateUpdate(prev, A, state('pc', false), 2).defaultRoom).toBe(B);
    // another device of the room starts: that is a start
    expect(roomStateUpdate(prev, A, state('tv', true), 2).defaultRoom).toBe(A);
  });
});

describe('roomsUpdate', () => {
  it('follows a room whose id changed (a device with a further address joined)', () => {
    const prev = {
      devices,
      rooms,
      view: B,
      defaultRoom: B,
      roomStates: { [B]: { state: state('phone', true), at: 3 } },
    };
    const B2 = 'r-000000000000';
    const next = roomsUpdate(
      prev,
      [device('pc', A, true), device('tv', A), device('phone', B2, true)],
      [rooms[0], { id: B2, active: 'phone' }],
    );
    expect(next.view).toBe(B2);
    expect(next.defaultRoom).toBe(B2);
    expect(next.roomStates[B2]).toEqual(prev.roomStates[B]);
  });

  it('keeps the pick while its room is listed, and drops a room that is gone', () => {
    const prev = { devices, rooms, view: B, defaultRoom: A, roomStates: {} };
    expect(roomsUpdate(prev, devices, rooms).view).toBe(B);
    expect(roomsUpdate(prev, devices.slice(0, 2), [rooms[0]]).view).toBeNull();
  });
});

describe('roomLabel', () => {
  it('shows the name the user gave the server, else the word for music server, numbered when names repeat', () => {
    expect(roomLabel({ id: A, name: 'Server A', active: null }, t)).toBe('Server A');
    expect(roomLabel({ id: B, active: null }, t)).toBe('devices.room.unnamed');

    expect(roomLabel({ id: A, name: 'Server A', n: 2, active: null }, t)).toBe(
      'devices.room.numbered {"name":"Server A","n":2}',
    );

    expect(roomLabel({ id: B, n: 1, active: null }, t)).toBe(
      'devices.room.numbered {"name":"devices.room.unnamed","n":1}',
    );
  });
});
