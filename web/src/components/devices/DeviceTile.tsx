import { Cast, Monitor, Smartphone, Tv } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { hub } from '../../hub/HubConnection.ts';
import type { Device } from '../../types.ts';

function OutputIcon({ device }: { device: Device }) {
  if (device.castFrom) return <Cast />;
  if (device.kind === 'tv') return <Tv />;
  return device.kind === 'phone' ? <Smartphone /> : <Monitor />;
}

/** A player; tapping one that is not playing moves playback there. */
export function DeviceTile({ device }: { device: Device }) {
  const { t } = useTranslation();
  const selected = device.active || !!device.follower;
  const source = selected && device.castFrom ? t('devices.castingFrom', { name: device.castFrom }) : undefined;

  return (
    <div className="device-output">
      <button
        className={selected ? 'dev active' : 'dev'}
        type="button"
        title={source}
        onClick={() => hub.transfer(device.id)}
      >
        <OutputIcon device={device} />
        {source && <span className="cast-source">{source}</span>}
        <span className="name">{device.name}</span>
      </button>
      {device.groupCapable && (
        <label className="device-check">
          <input
            type="checkbox"
            aria-label={device.name}
            checked={selected}
            onChange={(event) => hub.send({ t: 'group-output', to: device.id, enabled: event.target.checked })}
          />
        </label>
      )}
    </div>
  );
}
