// The update notice (docs/PROTOCOL.md, "Update notice"): looks up the newest released hub version on GitHub at most
// once a day and reports a higher one. It only tells; it never updates anything.
import type { UpdateInfo } from '../shared/protocol.ts';

export type { UpdateInfo };

export const RELEASES_URL = 'https://api.github.com/repos/Psysonic/psysonic-hub/releases/latest';
const RELEASES_PAGE = 'https://github.com/Psysonic/psysonic-hub/releases';
const API_VERSION = '2026-03-10';
export const FIRST_CHECK_MS = 60_000; // shortly after the start, once the hub is up
export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 10_000;

type Version = { core: [number, number, number]; pre: boolean };

/** "1.2.3" or "v1.2.3", optionally with a pre-release part ("-rc.1"); null for anything else. */
function parseVersion(v: string): Version | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/.exec(v.trim());
  return m ? { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: !!m[4] } : null;
}

/** A released `candidate` (no release candidate) higher than `current`. A final version beats its own release candidate. */
export function isNewer(candidate: string, current: string): boolean {
  const c = parseVersion(candidate);
  const h = parseVersion(current);
  if (!c || c.pre || !h) return false;
  for (let i = 0; i < 3; i++) if (c.core[i] !== h.core[i]) return c.core[i] > h.core[i];
  return h.pre;
}

/** The release notes link: only ever a page on GitHub. */
const notesUrl = (v: unknown) => (typeof v === 'string' && v.startsWith(`${RELEASES_PAGE}/`) ? v : RELEASES_PAGE);

export interface UpdateCheckOptions {
  /** The hub's own version. */
  current: string;
  /** False with HUB_UPDATE_CHECK=off: nothing is ever asked. */
  enabled: boolean;
  onFound: (info: UpdateInfo) => void;
  fetch?: typeof globalThis.fetch;
  setTimer?: (run: () => void, ms: number) => void;
}

const unrefTimer = (run: () => void, ms: number) => void setTimeout(run, ms).unref();

export function createUpdateCheck({ current, enabled, onFound, fetch = globalThis.fetch, setTimer = unrefTimer }: UpdateCheckOptions) {
  let etag = '';
  let found: UpdateInfo | null = null;

  /** One look. No network, an error or nothing newer leaves what was found (a found version stays true while the hub runs). */
  async function check(): Promise<UpdateInfo | null> {
    try {
      const res = await fetch(RELEASES_URL, {
        headers: {
          accept: 'application/vnd.github+json',
          'x-github-api-version': API_VERSION,
          'user-agent': 'psysonic-hub',
          ...(etag ? { 'if-none-match': etag } : {}),
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) return found; // 304 Not Modified included
      const release = (await res.json()) as Record<string, unknown>;
      etag = res.headers.get('etag') ?? '';
      const tag = typeof release.tag_name === 'string' ? release.tag_name : '';
      if (release.draft === true || release.prerelease === true || !isNewer(tag, current)) return found;
      const version = tag.replace(/^v/, '');
      if (found?.version !== version) {
        found = { version, current, url: notesUrl(release.html_url) };
        onFound(found);
      }
    } catch {
      // no network or a broken answer: try again tomorrow
    }
    return found;
  }

  function start() {
    if (!enabled) return;
    const run = () => void check().finally(() => setTimer(run, CHECK_INTERVAL_MS));
    setTimer(run, FIRST_CHECK_MS);
  }

  return { check, start };
}
