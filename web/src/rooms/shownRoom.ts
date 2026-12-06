import type { HubState } from '../store/useHubStore.ts';
import type { Device } from '../types.ts';

export type RoomView = Pick<HubState, 'rooms' | 'view' | 'defaultRoom'>;

const listed = (s: RoomView, id: string | null): id is string => !!id && s.rooms.some((r) => r.id === id);

/** The room the remote shows: the one the user picked, else the default room, else the first. None without rooms. */
export function shownRoom(s: RoomView): string | undefined {
  if (listed(s, s.view)) return s.view;
  if (listed(s, s.defaultRoom)) return s.defaultRoom;
  return s.rooms[0]?.id;
}

/** A device of `room` (any device while no room is shown, or when the device has none). */
export const inRoom = (room: string | undefined, d: Device): boolean => !room || !d.room || d.room === room;

/** A device the remote's controls reach: one of the shown room (any device while the hub lists no rooms). */
export const inShownRoom = (s: RoomView, d: Device): boolean => inRoom(shownRoom(s), d);
