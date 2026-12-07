import type { HubState } from '../store/useHubStore.ts';
import type { Device, RoomInfo } from '../types.ts';

type Rooms = Pick<HubState, 'devices' | 'rooms' | 'view' | 'defaultRoom' | 'roomStates'>;

/**
 * The new room list. A room id can change when a device with a further address joins or leaves (docs/PROTOCOL.md,
 * "Rooms"): the pick, the default room and the known state move to the room its devices are in now. A room that
 * is gone with all its devices is dropped from the pick.
 */
export function roomsUpdate(
  prev: Rooms,
  devices: Device[],
  rooms: RoomInfo[],
): Pick<HubState, 'rooms' | 'view' | 'defaultRoom' | 'roomStates'> {
  const listed = new Set(rooms.map((r) => r.id));
  const roomOf = new Map(devices.map((d) => [d.id, d.room]));

  /** Where an old room went: itself while listed, else the listed room of one of its devices. */
  const moved = (id: string | null): string | null => {
    if (!id || listed.has(id)) return id;

    for (const d of prev.devices) {
      const now = d.room === id ? roomOf.get(d.id) : undefined;
      if (now && listed.has(now)) return now;
    }

    return null;
  };

  const roomStates = { ...prev.roomStates };

  for (const id of Object.keys(prev.roomStates)) {
    const to = moved(id);
    if (to && to !== id && !roomStates[to]) roomStates[to] = prev.roomStates[id];
  }

  return { rooms, view: moved(prev.view), defaultRoom: moved(prev.defaultRoom) ?? prev.defaultRoom, roomStates };
}
