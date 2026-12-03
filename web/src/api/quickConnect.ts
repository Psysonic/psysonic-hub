import { STORAGE } from '../constants.ts';
import { useHubStore } from '../store/useHubStore.ts';
import { storage } from '../utils/storage.ts';

export type QuickConnectResult = { name: string } | { error: 'invalid_code' | 'too_many_failed_attempts' | 'failed' };

/**
 * Look up (`check`) or confirm (`approve`) the code a TV shows (docs/PROTOCOL.md "Quick Connect").
 * Signed in like the token settings: the login session, or in token mode the token itself.
 */
export async function quickConnect(step: 'check' | 'approve', code: string): Promise<QuickConnectResult> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (useHubStore.getState().mode === 'token') headers.authorization = 'Bearer ' + storage.get(STORAGE.token);

  try {
    const r = await fetch(`/quick-connect/${step}`, {
      method: 'POST',
      headers,
      credentials: 'same-origin',
      body: JSON.stringify({ code }),
    });
    const data = (await r.json().catch(() => ({}))) as { name?: string; error?: string };
    if (r.ok && typeof data.name === 'string') return { name: data.name };
    if (data.error === 'invalid_code' || data.error === 'too_many_failed_attempts') return { error: data.error };
    return { error: 'failed' };
  } catch {
    return { error: 'failed' };
  }
}

/** The six digits of a typed code (spaces and dashes ignored), or null. */
export function codeDigits(input: string): string | null {
  const digits = input.replace(/[\s\-–.·]/g, '');
  return /^\d{6}$/.test(digits) ? digits : null;
}
