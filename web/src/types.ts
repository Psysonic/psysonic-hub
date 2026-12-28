import type { ALBUM_SORTS, LIBRARY_TABS } from './constants.ts';

export type * from '../../shared/protocol.ts';

export type AuthMode = 'password' | 'token';
export type ConnectionStatus =
  | 'notConnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'lockedOut'
  | 'tooManyConnections'
  | 'signedOut'
  | 'wrongToken';
export type LibraryTab = (typeof LIBRARY_TABS)[number];
export type RemoteAlbumSort = (typeof ALBUM_SORTS)[number];
export type Page = 'remote' | 'stats' | 'settings';
/** A message for the page, translated where it is shown, so it follows a language change. */
export interface Notice {
  key: string;
  values?: Record<string, number | string>;
}
/** The web login, as the Settings page shows it (GET /settings/password). */
export interface PasswordInfo {
  mode: AuthMode;
  user: string;
  /** 'env' = HUB_PASSWORD, 'stored' = changed in the page, 'none' = no password (token mode). */
  source: 'env' | 'stored' | 'none';
  /** When it was changed in the page (ISO time). */
  changedAt: string | null;
  /** HUB_PASSWORD applies and looks guessable. */
  weak: boolean;
  /** False when the hub has no data dir to keep a password changed in the page. */
  canStore: boolean;
}
export interface TokenInfo {
  token: string;
  /** 'env' = set by HUB_TOKEN on the server (cannot be regenerated from the page). */
  source: 'env' | 'generated';
}
