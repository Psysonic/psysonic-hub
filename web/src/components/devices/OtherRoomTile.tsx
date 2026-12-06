import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { hub } from '../../hub/HubConnection.ts';
import type { Device } from '../../types.ts';
import { OutputIcon } from './OutputIcon.tsx';

interface Props {
  device: Device;
  /** The device's room: a music server the remote does not show. */
  room: string;
  /** What plays there, in words (only on the room's active device). */
  nowPlaying?: string;
}

/** A player on another music server. A tap shows that server in the remote; no music moves between servers. */
export function OtherRoomTile({ device, room, nowPlaying }: Props) {
  const { t } = useTranslation();
  const hintId = useId();

  return (
    <div className="device-output">
      <button className="dev" type="button" aria-describedby={hintId} onClick={() => hub.showRoom(room)}>
        <OutputIcon device={device} />
        <span className="label">
          <span className="name">{device.name}</span>
          {nowPlaying && <span className="playing-there">{nowPlaying}</span>}
        </span>
        <span id={hintId} hidden>
          {t('devices.room.tapShows')}
        </span>
      </button>
    </div>
  );
}
