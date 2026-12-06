import { CircleAlert } from 'lucide-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { useHubStore } from '../../store/useHubStore.ts';
import type { Device } from '../../types.ts';
import { DeviceTile } from './DeviceTile.tsx';

/** How long a failed switch stays on screen. */
const ERROR_MS = 10_000;

/** Same rule as the hub: unknown servers count as compatible. */
const sameServer = (a: Device, b: Device) =>
  !a.server.length || !b.server.length || a.server.some((k) => b.server.includes(k));

/** Why a switch failed, in words: the hub's reason codes (docs/PROTOCOL.md). */
const REASONS: Record<string, string> = {
  server_mismatch: 'devices.failed.serverMismatch',
  queue_save_failed: 'devices.failed.saveFailed',
  queue_sync_disabled: 'devices.failed.syncDisabled',
  queue_unavailable: 'devices.failed.loadFailed',
  takeover_failed: 'devices.failed.loadFailed',
  cast_timeout: 'devices.failed.loadFailed',
  device_cannot_play: 'devices.failed.cannotPlay',
  timeout: 'devices.failed.noAnswer',
  started_elsewhere: 'devices.failed.startedElsewhere',
};

export function DevicesCard() {
  const { t } = useTranslation();
  const devices = useHubStore((s) => s.devices);
  const serverCheck = useHubStore((s) => s.serverCheck);
  const error = useHubStore((s) => s.transferError);

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => useHubStore.setState({ transferError: null }), ERROR_MS);
    return () => clearTimeout(timer);
  }, [error]);

  const active = devices.find((d) => d.active);
  // Only a group-capable player leads a group (a Cast receiver or a TV app plays on its own).
  const leader = active?.groupCapable ? active : undefined;
  const leadsGroup = devices.some((d) => d.follower);
  const canJoin = (d: Device) =>
    !!leader && d.id !== leader.id && !!d.groupCapable && (!serverCheck || sameServer(leader, d));

  const name = (id?: string) => devices.find((d) => d.id === id)?.name ?? t('devices.unknown');
  const reasonKey = error ? REASONS[error.reason] : undefined;

  return (
    <section id="devicesCard" className="card">
      <h2>{t('devices.playOn')}</h2>
      <div id="devices">
        {devices.map((d) => (
          <DeviceTile key={d.id} device={d} leadsGroup={d.active && leadsGroup} canJoin={canJoin(d)} />
        ))}
      </div>
      <div className="sub gap-top-sm">{devices.length ? '' : t('devices.none')}</div>
      <div role="status">
        {error && (
          <p className="switch-failed">
            <CircleAlert aria-hidden="true" />
            <span>
              <strong>{t('devices.switchFailed', { name: name(error.to) })}</strong>
              {reasonKey && <> {t(reasonKey, { from: name(error.from), name: name(error.to) })}</>}
            </span>
          </p>
        )}
      </div>
    </section>
  );
}
