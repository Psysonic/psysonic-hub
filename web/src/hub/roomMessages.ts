import { roomStateUpdate } from '../rooms/roomStateUpdate.ts';
import { roomsUpdate } from '../rooms/roomsUpdate.ts';
import { shownState } from '../rooms/shownState.ts';
import { type HubState, selectActiveDevice, type TransferError, useHubStore } from '../store/useHubStore.ts';
import type { Device, RelayedState, RoomInfo, WelcomeMessage } from '../types.ts';
import { playersUpdate } from './playersUpdate.ts';
import { welcomeState } from './welcomeState.ts';

// What the hub's messages change in the store. `state` always follows the shown room (docs/PROTOCOL.md, "Rooms").

/** Applies a change and keeps `state` on the shown room (rooms, their states and the pick all decide which). */
export const setShown = (change: (s: HubState) => Partial<HubState>) =>
  useHubStore.setState((s) => {
    const next = { ...s, ...change(s) };
    return { ...next, ...shownState(next) };
  });

/** The welcome. A reconnect keeps the room the user picked, also when its id changed meanwhile. */
export function applyWelcome(m: WelcomeMessage): void {
  setShown((s) => {
    const next = welcomeState(m);
    return { ...next, view: roomsUpdate(s, next.devices ?? [], next.rooms ?? []).view };
  });
}

/** A new player and room list. */
export function applyDevices(devices: Device[], rooms: RoomInfo[] | undefined): void {
  setShown((s) => {
    const players = playersUpdate(devices, s.queues);
    return { ...players, ...roomsUpdate(s, players.devices, rooms ?? []) };
  });
}

/** A room's new state (a hub that lists no rooms names none). */
export function applyState(state: RelayedState, room: string | undefined): void {
  if (!room) return useHubStore.setState({ state, stateAt: Date.now() });
  setShown((s) => roomStateUpdate(s, room, state));
}

/** A switch that did not happen. It was within the target's room: name the device that was playing there. */
export function failedSwitch(s: HubState, to: string, reason: string): TransferError {
  const room = s.devices.find((d) => d.id === to)?.room;
  const playing = room ? s.devices.find((d) => d.active && d.room === room) : undefined;
  return { to, from: (playing ?? selectActiveDevice(s))?.id, reason, at: Date.now() };
}
