import type { HubState } from '../store/useHubStore.ts';
import { type RoomView, shownRoom } from './shownRoom.ts';

/** The shown room's state for `state`/`stateAt`; nothing changes while the hub lists no rooms. */
export function shownState(s: RoomView & Pick<HubState, 'roomStates'>): Partial<Pick<HubState, 'state' | 'stateAt'>> {
  const room = shownRoom(s);
  if (!room) return {};
  const entry = s.roomStates[room];
  return entry ? { state: entry.state, stateAt: entry.at } : { state: null, stateAt: 0 };
}
