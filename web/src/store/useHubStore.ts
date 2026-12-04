import { create } from 'zustand';

import type {
  AuthMode,
  ConnectionStatus,
  Device,
  Notice,
  Page,
  QueueWindow,
  RelayedState,
  SyncCategory,
  SyncConfig,
} from '../types.ts';

export interface HubState {
  /** How the page signs in; null until the hub said. */
  mode: AuthMode | null;
  status: ConnectionStatus;
  /** The login card is shown (with an optional message) instead of the player. */
  login: { visible: boolean; message: Notice | null };
  /** Players only (web remotes are not listed). */
  devices: Device[];
  state: RelayedState | null;
  /** When `state` arrived (positions are extrapolated from it). */
  stateAt: number;
  queues: Record<string, QueueWindow>;
  catalog: SyncCategory[];
  syncConfig: SyncConfig;
  /** The hub welcomed this page at least once since signing in (the player cards show from then on). */
  welcomed: boolean;
  /** Which page of the remote is shown. */
  page: Page;
  /** The hub checks that grouped devices use the same music server + account. */
  serverCheck: boolean;
  /** The last switch this page asked for that did not happen (shown under Play on). */
  transferError: TransferError | null;
}

export interface TransferError {
  /** The device playback should have moved to, and the one that was playing then. */
  to: string;
  from?: string;
  reason: string;
  at: number;
}

export const initialHubState: HubState = {
  mode: null,
  status: 'notConnected',
  login: { visible: false, message: null },
  devices: [],
  state: null,
  stateAt: 0,
  queues: {},
  catalog: [],
  syncConfig: {},
  welcomed: false,
  page: 'remote',
  serverCheck: true,
  transferError: null,
};

/** What the hub told this page. Written by the connection, read by the components. */
export const useHubStore = create<HubState>()(() => ({ ...initialHubState }));

/** The device that is playing, if any. */
export const selectActiveDevice = (s: HubState): Device | undefined => s.devices.find((d) => d.active);
