import type { TokenInfo } from '../types.ts';
import { pageAuthHeaders } from './pageAuth.ts';

/**
 * The device token, or (with `regenerate`) a new one replacing it. The page proves it is signed in
 * with its login session, or in token mode with the token it signed in with.
 */
export async function deviceToken(regenerate = false): Promise<TokenInfo | { error: string }> {
  try {
    const r = await fetch('/settings/token', {
      method: regenerate ? 'POST' : 'GET',
      headers: pageAuthHeaders(),
      credentials: 'same-origin',
      ...(regenerate ? { body: '{}' } : {}),
    });
    const data = (await r.json().catch(() => ({}))) as Partial<TokenInfo> & { error?: string };
    if (!r.ok || !data.token) return { error: data.error ?? 'failed' };
    return { token: data.token, source: data.source ?? 'generated' };
  } catch {
    return { error: 'unreachable' };
  }
}
