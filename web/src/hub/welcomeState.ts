import type { HubState, RoomState } from '../store/useHubStore.ts';
import type { WelcomeMessage } from '../types.ts';

/** Every room's state from the welcome (a hub that lists no rooms sends only `state`). */
function welcomeRoomStates(m: WelcomeMessage, now: number): Record<string, RoomState> {
  if (m.states) return Object.fromEntries(Object.entries(m.states).map(([room, state]) => [room, { state, at: now }]));
  return m.room && m.state ? { [m.room]: { state: m.state, at: now } } : {};
}

/**
 * What the page knows after the hub's welcome (remotes are not listed as players). The room the user picked
 * stays picked across a reconnect; `state` is then set from the shown room (see shownState).
 */
export function welcomeState(m: WelcomeMessage, now = Date.now()): Partial<HubState> {
  return {
    status: 'connected',
    welcomed: true,
    login: { visible: false, message: null },
    catalog: m.syncCatalog ?? [],
    syncConfig: m.syncConfig ?? {},
    devices: m.devices.filter((d) => d.kind !== 'web'),
    rooms: m.rooms ?? [],
    roomStates: welcomeRoomStates(m, now),
    defaultRoom: m.room ?? null,
    queues: m.queues ?? {},
    serverCheck: m.serverCheck !== false,
    update: m.update ?? null,
    ...(m.state ? { state: m.state, stateAt: now } : {}),
  };
}
