import { Cast, Check, Monitor, Plus, Smartphone, Tv } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { hub } from '../../hub/HubConnection.ts';
import type { Device } from '../../types.ts';

function OutputIcon({ device }: { device: Device }) {
  if (device.castFrom) return <Cast aria-hidden="true" />;
  if (device.kind === 'tv') return <Tv aria-hidden="true" />;
  return device.kind === 'phone' ? <Smartphone aria-hidden="true" /> : <Monitor aria-hidden="true" />;
}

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

/** A player. A tap moves playback there and ends a running group. */
export function DeviceTile({ device, leadsGroup, canJoin }: Props) {
  const { t } = useTranslation();
  const selected = device.active || !!device.follower;
  const source = selected && device.castFrom ? t('devices.castingFrom', { name: device.castFrom }) : undefined;

  return (
    <div className="device-output">
      <button
        className={selected ? 'dev active' : 'dev'}
        type="button"
        title={source}
        aria-current={device.active ? 'true' : undefined}
        onClick={() => hub.transfer(device.id)}
      >
        <OutputIcon device={device} />
        {source && <span className="cast-source">{source}</span>}
        <span className="name">{device.name}</span>
        {device.active && <PlayingChip leadsGroup={leadsGroup} />}
      </button>
      {canJoin && <JoinButton device={device} />}
    </div>
  );
}
