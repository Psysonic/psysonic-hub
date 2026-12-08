import { CircleAlert } from 'lucide-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { inRoom, shownRoom } from '../../rooms/shownRoom.ts';
import { useHubStore } from '../../store/useHubStore.ts';
import type { Device } from '../../types.ts';
import { joinMeta } from '../../utils/joinMeta.ts';
import { CastGroup } from './CastGroup.tsx';
import { DeviceTile } from './DeviceTile.tsx';
import { OtherRoomTile } from './OtherRoomTile.tsx';
import { RoomGroup } from './RoomGroup.tsx';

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
  const rooms = useHubStore((s) => s.rooms);
  const roomStates = useHubStore((s) => s.roomStates);
  const shown = useHubStore(shownRoom);

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => useHubStore.setState({ transferError: null }), ERROR_MS);
    return () => clearTimeout(timer);
  }, [error]);

  // The remote shows one room (music server + account) at a time: groups only form there.
  const here = (d: Device) => inRoom(shown, d);
  const active = devices.find((d) => d.active && here(d));
  // Only a group-capable player leads a group (a Cast receiver or a TV app plays on its own).
  const leader = active?.groupCapable ? active : undefined;
  const leadsGroup = devices.some((d) => d.follower && here(d));
  const canJoin = (d: Device) =>
    !!leader && here(d) && d.id !== leader.id && !!d.groupCapable && (!serverCheck || sameServer(leader, d));

  /** What another room plays, in words, for its active device's tile. */
  const playingThere = (room: string) => {
    const s = roomStates[room]?.state;
    const track = joinMeta(s?.title, s?.artist);
    return s && track ? t(s.playing ? 'devices.room.playing' : 'devices.room.paused', { track }) : undefined;
  };

  const tile = (d: Device) =>
    here(d) || !d.room ? (
      <DeviceTile key={d.id} device={d} leadsGroup={d.active && leadsGroup} canJoin={canJoin(d)} />
    ) : (
      <OtherRoomTile key={d.id} device={d} room={d.room} nowPlaying={d.active ? playingThere(d.room) : undefined} />
    );

  /** The apps first, then the Cast receivers phones announce, in a group of their own. */
  const list = (ds: Device[], castLevel: 3 | 4) => {
    const casts = ds.filter((d) => d.castFrom);
    return (
      <>
        <div className="device-list">{ds.filter((d) => !d.castFrom).map(tile)}</div>
        {casts.length > 0 && <CastGroup level={castLevel}>{casts.map(tile)}</CastGroup>}
      </>
    );
  };

  const name = (id?: string) => devices.find((d) => d.id === id)?.name ?? t('devices.unknown');
  const reasonKey = error ? REASONS[error.reason] : undefined;

  return (
    <section id="devicesCard" className="card">
      <h2>{t('devices.playOn')}</h2>
      {rooms.length > 1 ? (
        // Several music servers: one group each (docs/PROTOCOL.md, "Rooms"). One server looks as it always did.
        <div id="devices" className="rooms">
          {rooms.map((r) => (
            <RoomGroup key={r.id} room={r} shown={r.id === shown}>
              {list(
                devices.filter((d) => d.room === r.id),
                4,
              )}
            </RoomGroup>
          ))}
        </div>
      ) : (
        <div id="devices">{list(devices, 3)}</div>
      )}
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
