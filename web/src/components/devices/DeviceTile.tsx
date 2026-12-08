import { Check, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { hub } from '../../hub/HubConnection.ts';
import type { Device } from '../../types.ts';
import { DeviceLabel } from './DeviceLabel.tsx';
import { OutputIcon } from './OutputIcon.tsx';

/** Adds a device to the playing device's group, or (pressed) takes it out again. */
function JoinButton({ device }: { device: Device }) {
  const { t } = useTranslation();
  const following = !!device.follower;

  return (
    <button
      className={following ? 'join on' : 'join'}
      type="button"
      aria-pressed={following}
      aria-label={t(following ? 'devices.leaveGroupOf' : 'devices.joinGroupOf', { name: device.name })}
      onClick={() => hub.groupOutput(device.id, !following)}
    >
      {following ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
      <span>{t(following ? 'devices.playingAlong' : 'devices.playAlong')}</span>
    </button>
  );
}

/** Says in words that this device plays (or leads a group), so it does not rest on colour alone. */
function PlayingChip({ leadsGroup }: { leadsGroup: boolean }) {
  const { t } = useTranslation();

  return <span className="chip">{t(leadsGroup ? 'devices.leadsGroup' : 'devices.nowPlaying')}</span>;
}

interface Props {
  device: Device;
  /** Some device plays along with this one (only set on the playing device). */
  leadsGroup: boolean;
  /** This device can join the playing device's group (or is in it). */
  canJoin: boolean;
}

/**
 * A player of the shown music server, as one row: a tap moves playback there and ends a running group;
 * "Play along" sits at the row's end, where the playing device says that it plays.
 */
export function DeviceTile({ device, leadsGroup, canJoin }: Props) {
  const selected = device.active || !!device.follower;

  return (
    <div className={selected ? 'device-output active' : 'device-output'}>
      <button
        className="dev"
        type="button"
        aria-current={device.active ? 'true' : undefined}
        onClick={() => hub.transfer(device.id)}
      >
        <OutputIcon device={device} />
        <DeviceLabel device={device} />
        {device.active && <PlayingChip leadsGroup={leadsGroup} />}
      </button>
      {canJoin && <JoinButton device={device} />}
    </div>
  );
}
