// Reference implementation of a server key (docs/PROTOCOL.md, "Server keys"), same steps as the apps
// (WebCrypto). The hub itself only compares keys; the tests use this to pin the documented values.

function normalizeUrl(raw: string): string {
  try {
    const u = new URL(raw.trim());
    return `${u.protocol}//${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return raw.trim().toLowerCase().replace(/\/+$/, '');
  }
}

export async function serverKey(token: string, url: string, user: string): Promise<string> {
  const enc = new TextEncoder();
  const secret = `${normalizeUrl(url)}\n${user.trim().toLowerCase()}`;
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(`psysonic-hub-server-key:${token.trim()}`), iterations: 100_000 },
    base,
    256,
  );
  return Buffer.from(bits).toString('hex');
}
