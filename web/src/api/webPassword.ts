import type { PasswordInfo } from '../types.ts';
import { pageAuthHeaders } from './pageAuth.ts';

export interface PasswordFailure {
  error: string;
  retryAfter?: number;
}

/** The web login as Settings shows it. */
export async function passwordInfo(): Promise<PasswordInfo | PasswordFailure> {
  try {
    const r = await fetch('/settings/password', { headers: pageAuthHeaders(), credentials: 'same-origin' });
    const data = (await r.json().catch(() => ({}))) as PasswordInfo & PasswordFailure;
    return r.ok && data.mode ? data : { error: data.error ?? 'failed' };
  } catch {
    return { error: 'unreachable' };
  }
}

/**
 * Changes the password (with a password: the current one and the new one) or sets the first one
 * (token mode: a user name and the new one). `signedOut` = how many other browsers were signed out.
 */
export async function savePassword(
  change: { current: string; next: string } | { user: string; next: string },
): Promise<{ signedOut: number } | PasswordFailure> {
  try {
    const r = await fetch('/settings/password', {
      method: 'POST',
      headers: pageAuthHeaders(),
      credentials: 'same-origin',
      body: JSON.stringify(change),
    });
    const data = (await r.json().catch(() => ({}))) as { signedOut?: number } & Partial<PasswordFailure>;
    if (!r.ok) return { error: data.error ?? 'failed', retryAfter: data.retryAfter };
    return { signedOut: data.signedOut ?? 0 };
  } catch {
    return { error: 'unreachable' };
  }
}
