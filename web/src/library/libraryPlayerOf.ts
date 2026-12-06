import { inShownRoom, type RoomView } from '../rooms/shownRoom.ts';
import type { HubState } from '../store/useHubStore.ts';

type Players = RoomView & Pick<HubState, 'devices'>;

/** The player whose library the remote shows: the shown room's active one, else one of that room, else the first. */
export function libraryPlayer(s: Players): string | undefined {
  const room = s.devices.filter((d) => inShownRoom(s, d));
  return (room.find((d) => d.active) ?? room[0] ?? s.devices[0])?.id;
}

/**
 * The library player for the page. None while the page is not connected: lookups in flight are lost with the
 * connection, so the library reloads once it is back. Picking another room reloads it the same way.
 */
export function libraryPlayerOf(s: Players & Pick<HubState, 'status'>): string {
  if (s.status !== 'connected') return '';
  return libraryPlayer(s) ?? '';
}
