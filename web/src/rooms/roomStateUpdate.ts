import type { HubState } from '../store/useHubStore.ts';
import type { RelayedState } from '../types.ts';

type Rooms = Pick<HubState, 'roomStates' | 'defaultRoom'>;

/**
 * A room's new state. Where playback starts (a device that was not playing in that room before) becomes the
 * default room, as on the hub: the remote follows it while the user has not picked a room.
 */
export function roomStateUpdate(prev: Rooms, room: string, state: RelayedState, now = Date.now()): Rooms {
  const before = prev.roomStates[room]?.state;
  const started = !!state.playing && !(before?.playing && before.from === state.from);
  return {
    roomStates: { ...prev.roomStates, [room]: { state, at: now } },
    defaultRoom: started ? room : prev.defaultRoom,
  };
}
