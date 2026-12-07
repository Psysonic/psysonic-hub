import { type ReactNode, useId } from 'react';
import { useTranslation } from 'react-i18next';

import { hub } from '../../hub/HubConnection.ts';
import { roomLabel } from '../../rooms/roomLabel.ts';
import type { RoomInfo } from '../../types.ts';

interface Props {
  room: RoomInfo;
  /** The remote shows this room: its buttons, queue and library are this server's. */
  shown: boolean;
  children: ReactNode;
}

/** The players of one music server + account. The shown one says so; any other can be shown instead. */
export function RoomGroup({ room, shown, children }: Props) {
  const { t } = useTranslation();
  const headingId = useId();

  return (
    <section className="room" aria-labelledby={headingId}>
      <div className="room-head">
        <h3 id={headingId}>{roomLabel(room, t)}</h3>
        {shown ? (
          <span className="room-shown">{t('devices.room.shown')}</span>
        ) : (
          <button
            type="button"
            className="room-show"
            aria-describedby={headingId}
            onClick={() => hub.showRoom(room.id)}
          >
            {t('devices.room.showHere')}
          </button>
        )}
      </div>
      <div className="room-devices">{children}</div>
    </section>
  );
}
