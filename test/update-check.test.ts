// The update notice (docs/PROTOCOL.md, "Update notice"): the hub looks up its newest release on GitHub at most
// once a day and tells web remotes about a higher version. GitHub is replaced by a stub here.
import assert from 'node:assert/strict';

import type { WebSocket } from 'ws';

import { loadConfig } from '../server/config.ts';
import { createHub } from '../server/core.ts';
import {
  CHECK_INTERVAL_MS,
  createUpdateCheck,
  FIRST_CHECK_MS,
  isNewer,
  RELEASES_URL,
  type UpdateInfo,
} from '../server/updateCheck.ts';
import { runningVersion } from '../server/version.ts';

type Msg = { t: string; [k: string]: any };
type FakeSocket = WebSocket & { inbox: Msg[] };
const socket = (): FakeSocket =>
  ({ readyState: 1, inbox: [] as Msg[], send(s: string) { this.inbox.push(JSON.parse(s)); }, close() {} }) as unknown as FakeSocket;
const last = (ws: FakeSocket, t: string) => [...ws.inbox].reverse().find((m) => m.t === t);

// ---- versions ----
assert.ok(isNewer('0.5.0', '0.4.3'));
assert.ok(isNewer('v0.5.0', '0.4.3'), 'a tag with v counts');
assert.ok(isNewer('0.10.0', '0.9.9'), 'numbers, not text');
assert.ok(isNewer('1.0.0', '0.99.99'));
assert.ok(!isNewer('0.4.3', '0.4.3'), 'the same version is not newer');
assert.ok(!isNewer('0.4.2', '0.4.3'));
assert.ok(!isNewer('0.5.0-rc.1', '0.4.3'), 'a release candidate never counts');
assert.ok(isNewer('0.5.0', '0.5.0-rc.2'), 'the final version is newer than its release candidate');
assert.ok(!isNewer('0.4.3', '0.5.0-rc.2'));
assert.ok(!isNewer('latest', '0.4.3'), 'anything else is not a version');
assert.ok(!isNewer('0.5', '0.4.3'));

// ---- the hub's own version ----
// The image of a release candidate is built from a tag whose package.json has the final version.
assert.equal(runningVersion('v0.5.0-rc.1', '0.5.0'), '0.5.0-rc.1', "a candidate's image knows it is one");
assert.equal(runningVersion('v0.5.0', '0.5.0'), '0.5.0');
assert.equal(runningVersion('0.5.0-rc.2', '0.5.0'), '0.5.0-rc.2', 'with or without v');
assert.equal(runningVersion(undefined, '0.5.0'), '0.5.0', 'outside the image: package.json');
assert.equal(runningVersion('', '0.5.0'), '0.5.0');
assert.equal(runningVersion('v0.4.3', '0.5.0'), '0.5.0', 'a tag of another version is ignored');
assert.equal(runningVersion('main', '0.5.0'), '0.5.0', 'anything else is ignored');
assert.ok(isNewer('0.5.0', runningVersion('v0.5.0-rc.1', '0.5.0')), 'a candidate hub sees the final version');

// ---- the lookup ----
interface Call { url: string; headers: Record<string, string> }
/** A fetch stub: answers in turn, records each request. */
function stub(...answers: (Response | Error)[]) {
  const calls: Call[] = [];
  const fetch = async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), headers: Object.fromEntries(new Headers(init?.headers).entries()) });
    const next = answers.shift();
    if (!next || next instanceof Error) throw next ?? new Error('no answer left');
    return next;
  };
  return { fetch: fetch as typeof globalThis.fetch, calls };
}
const release = (over: Record<string, unknown> = {}, etag = '"e1"') =>
  new Response(
    JSON.stringify({
      tag_name: 'v0.5.0', draft: false, prerelease: false,
      html_url: 'https://github.com/Psysonic/psysonic-hub/releases/tag/v0.5.0', ...over,
    }),
    { status: 200, headers: { 'content-type': 'application/json', etag } },
  );
const NEW: UpdateInfo = { version: '0.5.0', current: '0.4.3', url: 'https://github.com/Psysonic/psysonic-hub/releases/tag/v0.5.0' };

// a higher version is found and reported once; the next look sends the ETag and a 304 keeps it
{
  const found: UpdateInfo[] = [];
  const { fetch, calls } = stub(release(), new Response(null, { status: 304 }));
  const check = createUpdateCheck({ current: '0.4.3', enabled: true, fetch, onFound: (u) => found.push(u) });
  assert.deepEqual(await check.check(), NEW);
  assert.deepEqual(found, [NEW]);
  assert.equal(calls[0].url, RELEASES_URL);
  assert.equal(calls[0].headers['user-agent'], 'psysonic-hub', 'GitHub refuses requests without a User-Agent');
  assert.equal(calls[0].headers['x-github-api-version'], '2026-03-10');
  assert.equal(calls[0].headers['if-none-match'], undefined);
  assert.deepEqual(await check.check(), NEW);
  assert.equal(calls[1].headers['if-none-match'], '"e1"');
  assert.equal(found.length, 1, 'the same version is reported only once');
}
// nothing newer, a release candidate or a draft: no notice
for (const answer of [release({ tag_name: 'v0.4.3' }), release({ prerelease: true }), release({ draft: true }), release({ tag_name: 'v0.5.0-rc.1' })]) {
  const found: UpdateInfo[] = [];
  const { fetch } = stub(answer);
  const check = createUpdateCheck({ current: '0.4.3', enabled: true, fetch, onFound: (u) => found.push(u) });
  assert.equal(await check.check(), null);
  assert.deepEqual(found, []);
}
// no network, an error status or a broken answer: no notice and no exception
for (const answer of [new TypeError('fetch failed'), new Response('rate limited', { status: 403 }), new Response('not json', { status: 200 })]) {
  const { fetch } = stub(answer);
  const check = createUpdateCheck({ current: '0.4.3', enabled: true, fetch, onFound: () => assert.fail('nothing to report') });
  assert.equal(await check.check(), null);
}
// a failed look later on keeps what was found: the hub still runs the old version
{
  const { fetch } = stub(release(), new TypeError('fetch failed'));
  const check = createUpdateCheck({ current: '0.4.3', enabled: true, fetch, onFound: () => {} });
  await check.check();
  assert.deepEqual(await check.check(), NEW);
}
// the link only ever points to GitHub
{
  const { fetch } = stub(release({ html_url: 'https://evil.example.com/' }));
  const check = createUpdateCheck({ current: '0.4.3', enabled: true, fetch, onFound: () => {} });
  assert.equal((await check.check())?.url, 'https://github.com/Psysonic/psysonic-hub/releases');
}

// ---- when it looks ----
{
  const timers: { ms: number; run: () => void }[] = [];
  const setTimer = (run: () => void, ms: number) => void timers.push({ run, ms });
  const { fetch, calls } = stub(release({ tag_name: 'v0.4.3' }), release({ tag_name: 'v0.4.3' }));
  const check = createUpdateCheck({ current: '0.4.3', enabled: true, fetch, onFound: () => {}, setTimer });
  check.start();
  assert.deepEqual(timers.map((t) => t.ms), [FIRST_CHECK_MS], 'the first look is shortly after the start');
  assert.equal(calls.length, 0);
  timers[0].run();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.length, 1);
  assert.deepEqual(timers.map((t) => t.ms), [FIRST_CHECK_MS, CHECK_INTERVAL_MS], 'then once a day');
  assert.equal(CHECK_INTERVAL_MS, 24 * 60 * 60 * 1000);
}
// switched off (HUB_UPDATE_CHECK=off): never asks
assert.equal(loadConfig({}).cfg.updateCheck, true, 'on unless switched off');
assert.equal(loadConfig({ HUB_UPDATE_CHECK: 'off' }).cfg.updateCheck, false);
{
  const timers: number[] = [];
  const { fetch, calls } = stub();
  const check = createUpdateCheck({ current: '0.4.3', enabled: false, fetch, onFound: () => {}, setTimer: (_r, ms) => void timers.push(ms) });
  check.start();
  assert.deepEqual(timers, []);
  assert.equal(calls.length, 0);
}

// ---- the hub tells web remotes, not players ----
{
  const hub = createHub();
  const web = socket();
  const pc = socket();
  hub.join('web', { ws: web, name: 'Browser', kind: 'web', server: [] });
  hub.join('pc', { ws: pc, name: 'PC', kind: 'desktop', server: [] });
  assert.equal(last(web, 'welcome')!.update, undefined, 'no notice while nothing was found');
  hub.setUpdate(NEW);
  assert.deepEqual(last(web, 'update'), { t: 'update', ...NEW });
  assert.equal(last(pc, 'update'), undefined, 'players do not get it');
  const later = socket();
  hub.join('web-2', { ws: later, name: 'Browser', kind: 'web', server: [] });
  assert.deepEqual(last(later, 'welcome')!.update, NEW, 'a page that opens later gets it in the welcome');
  const tv = socket();
  hub.join('tv', { ws: tv, name: 'TV', kind: 'tv', server: [] });
  assert.equal(last(tv, 'welcome')!.update, undefined);
}

console.log('update check tests passed');
