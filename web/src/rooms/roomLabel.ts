import type { TFunction } from 'i18next';

import type { RoomInfo } from '../types.ts';

/**
 * A room's heading: exactly the name the user gave the music server in the app, else the word for "Music server".
 * Rooms with the same name are numbered; the hub never sends an address or a user name to tell them apart.
 */
export function roomLabel(room: RoomInfo, t: TFunction): string {
  const name = room.name ?? t('devices.room.unnamed');
  return room.n ? t('devices.room.numbered', { name, n: room.n }) : name;
}
