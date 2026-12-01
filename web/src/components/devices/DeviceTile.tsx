import { Monitor, Smartphone } from 'lucide-react';

import { hub } from '../../hub/HubConnection.ts';
import type { Device } from '../../types.ts';

/** A player; tapping one that is not playing moves playback there. */
export function DeviceTile({ device }: { device: Device }) {
  const selected = device.active || !!device.follower;
  const Icon = device.kind === 'phone' ? Smartphone : Monitor;

  return (
    <div className="device-output">
      <button className={selected ? 'dev active' : 'dev'} type="button" onClick={() => hub.transfer(device.id)}>
        <Icon />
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
