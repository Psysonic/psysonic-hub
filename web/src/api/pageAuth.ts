import { STORAGE } from '../constants.ts';
import { useHubStore } from '../store/useHubStore.ts';
import { storage } from '../utils/storage.ts';

/**
 * Headers for the page's own settings requests. With a password the login session cookie proves who
 * asks; in token mode the page sends the device token it signed in with.
 */
export function pageAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (useHubStore.getState().mode === 'token') headers.authorization = 'Bearer ' + storage.get(STORAGE.token);
  return headers;
}
