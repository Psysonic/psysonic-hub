// REST API for automations (Home Assistant, Stream Deck, shell scripts...) and a live event stream.
// It only translates requests into the same commands the apps use; it never touches your music server.
import type { IncomingMessage, ServerResponse } from 'node:http';

import type { createAuth } from './auth.ts';
import type { Config } from './config.ts';
import type { ApiResult, createHub } from './core.ts';
import { type Headers, readJson } from './http.ts';
import type { createLibrary } from './library.ts';

interface ApiDeps {
  hub: ReturnType<typeof createHub>;
  library: ReturnType<typeof createLibrary>;
  auth: ReturnType<typeof createAuth>;
  cfg: Config;
  baseHeaders: (req?: IncomingMessage) => Headers;
}

const MAX_SSE = 20;
const RATE_PER_MIN = 600;
const COVER_FALLBACK_SIZE = 600;
const COVER_FALLBACK_WAIT_MS = 3000; // a player that does not answer must not hold up the page
const COVER_FALLBACK_MISS_MS = 30_000; // after a miss, do not ask the player again for a while

export function createApi({ hub, library, auth, cfg, baseHeaders }: ApiDeps) {
  const sse = new Set<ServerResponse>();
  const rate = new Map<string, { n: number; reset: number }>(); // by client address
  setInterval(() => { const now = Date.now(); for (const [ip, r] of rate) if (r.reset < now) rate.delete(ip); }, 60_000).unref();

  const cors = (req: IncomingMessage): Headers => {
    const origin = req.headers.origin;
    return origin && cfg.corsOrigins.includes(origin)
      ? { 'access-control-allow-origin': origin, vary: 'Origin' }
      : {};
  };

  const json = (req: IncomingMessage, res: ServerResponse, status: number, body: unknown, extra: Headers = {}) => {
    res.writeHead(status, {
      ...baseHeaders(req), ...cors(req), 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra,
    });
    res.end(JSON.stringify(body));
  };
  const fail = (req: IncomingMessage, res: ServerResponse, status: number, error: string, extra?: Headers) => json(req, res, status, { error }, extra);

  /**
   * The current track's cover when the playing device has not uploaded one (the hub restarted, or the
   * phone reconnected mid-track and only uploads on the next track): library artwork for the track's
   * cover art id, fetched through a connected player. Null at once when that is not possible.
   */
  const coverMiss = new Map<string, number>(); // cover art id -> time of the last miss
  async function coverFromLibrary(track: string) {
    const now = hub.nowPlaying(track);
    if (!now?.coverArt || (track && track !== now.trackId)) return null;
    const { coverArt, room } = now;
    if (Date.now() - (coverMiss.get(coverArt) ?? -Infinity) < COVER_FALLBACK_MISS_MS) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = Symbol('late'); // still on its way: it lands in the art cache, the next try gets it
    const art = await Promise.race([
      library.getArt(coverArt, COVER_FALLBACK_SIZE, room),
      new Promise<typeof late>((resolve) => { timer = setTimeout(() => resolve(late), COVER_FALLBACK_WAIT_MS); }),
    ]);
    clearTimeout(timer);
    if (art === late) return null;
    if (art) coverMiss.delete(coverArt);
    else {
      coverMiss.set(coverArt, Date.now());
      if (coverMiss.size > 100) coverMiss.delete(coverMiss.keys().next().value as string);
    }
    return art;
  }

  // ---- live event stream (SSE) ----
  let sseTimer: NodeJS.Timeout | null = null;
  const pushSnapshot = () => {
    sseTimer = null;
    if (!sse.size) return;
    const data = JSON.stringify(hub.snapshot(cfg.publicUrl));
    for (const res of sse) res.write(`event: state\ndata: ${data}\n\n`);
  };
  hub.events.on('change', () => { if (!sseTimer && sse.size) sseTimer = setTimeout(pushSnapshot, 150); }); // coalesce bursts
  setInterval(() => { for (const res of sse) res.write(': ping\n\n'); }, 20_000).unref();

  function openStream(req: IncomingMessage, res: ServerResponse) {
    if (sse.size >= MAX_SSE) return fail(req, res, 503, 'too_many_streams');
    res.writeHead(200, {
      ...baseHeaders(req), ...cors(req), 'content-type': 'text/event-stream', 'cache-control': 'no-store',
      connection: 'keep-alive', 'x-accel-buffering': 'no',
    });
    res.write(`retry: 3000\nevent: state\ndata: ${JSON.stringify(hub.snapshot(cfg.publicUrl))}\n\n`);
    sse.add(res);
    req.on('close', () => sse.delete(res));
  }

  // ---- routes ----
  const SIMPLE = new Set(['play', 'pause', 'toggle', 'next', 'prev']);

  /** Returns true if the request was handled. */
  async function handle(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    if (!url.pathname.startsWith('/api/')) return false;

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        ...baseHeaders(req), ...cors(req),
        'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-allow-headers': 'authorization, content-type',
        'access-control-max-age': '600',
      });
      res.end();
      return true;
    }

    // rate limit per client address
    const ip = auth.clientIp(req);
    const now = Date.now();
    const r = rate.get(ip);
    if (!r || r.reset < now) {
      if (rate.size >= 10_000) rate.delete(rate.keys().next().value!); // bounded memory
      rate.set(ip, { n: 1, reset: now + 60_000 });
    }
    else if (++r.n > RATE_PER_MIN) {
      fail(req, res, 429, 'rate_limited', { 'retry-after': String(Math.ceil((r.reset - now) / 1000)) });
      return true;
    }

    // Wrong credentials count towards the same lockout as wrong logins (guessing a token must stay impractical).
    const wait = auth.blockedFor(req);
    if (wait) {
      fail(req, res, 429, 'too_many_failed_attempts', { 'retry-after': String(wait) });
      return true;
    }
    const { level, attempted } = auth.apiLevel(req, url);
    if (!level) {
      if (attempted) auth.penalize(req, 9);
      fail(req, res, 401, 'unauthorized', { 'www-authenticate': 'Bearer' });
      return true;
    }
    const route = url.pathname.slice(5); // after /api/

    // ----- read access -----
    if (req.method === 'GET') {
      if (route === 'state') {
        const room = url.searchParams.get('room');
        if (room && !hub.roomExists(room)) { fail(req, res, 404, 'unknown_room'); return true; }
        json(req, res, 200, hub.snapshot(cfg.publicUrl, room || undefined));
        return true;
      }
      if (route === 'devices') {
        const devices = hub.apiDevices(cfg.publicUrl, url.searchParams.get('playback') === '1');
        json(req, res, 200, { devices });
        return true;
      }
      if (route === 'queue' || route === 'library') {
        const room = url.searchParams.get('room') || undefined;
        if (room && !hub.roomExists(room)) { fail(req, res, 404, 'unknown_room'); return true; }
        if (route === 'queue') {
          json(req, res, 200, hub.apiQueue(room));
          return true;
        }

        const params = url.searchParams;
        const offset = params.get('offset');
        if (offset !== null && (!/^\d+$/.test(offset) || Number(offset) > 100_000)) {
          fail(req, res, 400, 'bad_request');
          return true;
        }
        const reply = await library.getLibrary({
          kind: params.get('kind'),
          id: params.get('id'),
          query: params.get('query'),
          sort: params.get('sort'),
          offset: offset === null ? undefined : Number(offset),
        }, room);
        if (res.destroyed) return true;
        if ('result' in reply) {
          json(req, res, 200, reply.result);
        } else {
          const status = reply.error === 'bad_request' ? 400
            : reply.error === 'busy' ? 429
              : reply.error === 'timeout' ? 504
                : reply.error === 'no_player' || reply.error === 'player_left' ? 503 : 502;
          fail(req, res, status, reply.error);
        }
        return true;
      }
      if (route === 'events') { openStream(req, res); return true; }
      if (route === 'cover') {
        const track = url.searchParams.get('track') || '';
        const c = hub.getCover(track) ?? (await coverFromLibrary(track));
        if (!c) { fail(req, res, 404, 'no_cover'); return true; }
        if (req.headers['if-none-match'] === `"${c.etag}"`) {
          res.writeHead(304, { ...baseHeaders(req), ...cors(req), etag: `"${c.etag}"` });
          res.end();
          return true;
        }
        res.writeHead(200, {
          ...baseHeaders(req), ...cors(req), 'content-type': c.mime, 'content-length': c.buf.length,
          etag: `"${c.etag}"`, 'cache-control': 'private, max-age=60',
        });
        res.end(c.buf);
        return true;
      }
      if (route === 'art') {
        // Library artwork, fetched through a connected player and cached (see server/library.ts).
        const art = await library.getArt(url.searchParams.get('id') || '', url.searchParams.get('size'), url.searchParams.get('room') || undefined);
        if (!art) { fail(req, res, 404, 'no_art'); return true; }
        if (req.headers['if-none-match'] === `"${art.etag}"`) {
          res.writeHead(304, { ...baseHeaders(req), ...cors(req), etag: `"${art.etag}"` });
          res.end();
          return true;
        }
        res.writeHead(200, {
          ...baseHeaders(req), ...cors(req), 'content-type': art.mime, 'content-length': art.buf.length,
          etag: `"${art.etag}"`, 'cache-control': 'private, max-age=86400',
        });
        res.end(art.buf);
        return true;
      }
      fail(req, res, 404, 'not_found');
      return true;
    }

    // ----- control access (needs API_TOKEN) -----
    if (req.method !== 'POST') { fail(req, res, 405, 'method_not_allowed', { allow: 'GET, POST, OPTIONS' }); return true; }
    if (level !== 'full') { fail(req, res, 403, 'read_only_credentials'); return true; }

    let body;
    try { body = await readJson(req); } catch (e) {
      const big = (e as Error).message === 'too_large';
      fail(req, res, big ? 413 : 400, big ? 'too_large' : 'bad_json', big ? { connection: 'close' } : {});
      return true;
    }
    const device = typeof body.device === 'string' ? body.device : undefined;
    const reply = (out: ApiResult) => { const { status, ...rest } = out; json(req, res, status, rest); return true; };

    if (route === 'command') return reply(hub.apiCommand(String(body.action), body.args, device));
    if (route === 'transfer') return reply(hub.apiTransfer(device));
    if (SIMPLE.has(route)) return reply(hub.apiCommand(route, null, device));
    if (route === 'play-item') return reply(hub.apiCommand('playItem', body, device));
    if (route === 'seek') return reply(hub.apiCommand('seek', body, device));
    if (route === 'volume') return reply(hub.apiCommand('volume', body, device));
    if (route === 'shuffle') return reply(hub.apiCommand('shuffle', body, device));
    if (route === 'repeat') return reply(hub.apiCommand('repeat', body, device));

    fail(req, res, 404, 'not_found');
    return true;
  }

  return { handle };
}
