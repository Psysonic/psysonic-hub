// Tests for the shared listening statistics: storing, duplicates, backups and the overview's numbers.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { createBackups, restoreFrom } from '../server/stats/backup.ts';
import { epochOf, openStatsDb } from '../server/stats/database.ts';
import { createImport } from '../server/stats/import.ts';
import { storePlays, takeIn } from '../server/stats/plays.ts';
import { historyDay, historyDays, historyRecap, historyYear, sessions } from '../server/stats/reports/history.ts';
import { overview as report } from '../server/stats/reports/index.ts';
import { nerd, nerdReport } from '../server/stats/reports/nerd/index.ts';
import { eddington } from '../server/stats/reports/records.ts';
import { longestStreak } from '../server/stats/reports/totals.ts';
import type { StatsNerdReport, StatsOverview, StatsPlay } from '../shared/stats.ts';
import { body, type TestProc } from './types.ts';

const T0 = Date.UTC(2026, 4, 10, 18, 0, 0);
const PC = { id: 'desk-0001', name: 'Desktop' };
const PHONE = { id: 'phone-0001', name: 'Phone' };
let seq = 0;
const play = (over: Partial<StatsPlay> = {}): StatsPlay => ({
  id: `e${++seq}`, startedAt: T0, tzOffsetMin: 0, listenedSec: 180, durationSec: 200, title: 'Title', artist: 'Band', album: 'Album', ...over,
});
/** As the page receives it. */
const overview = (...args: Parameters<typeof report>): StatsOverview => JSON.parse(JSON.stringify(report(...args)));
const counted = (db) => db.prepare('SELECT device_id, entry_id, source FROM counted ORDER BY n').all().map((r) => ({ ...r }));

// ---- storing: the same entry counts once, broken ones are refused ----
{
  const db = openStatsDb(':memory:');
  const a = play();
  assert.deepEqual(storePlays(db, PC, [a, play({ startedAt: T0 + 300_000 })]), { stored: 2, known: 0, rejected: 0 });
  assert.deepEqual(storePlays(db, PC, [a]), { stored: 0, known: 1, rejected: 0 });
  const broken = [play({ title: ' ' }), play({ startedAt: Date.now() + 9e8 }), play({ listenedSec: NaN }), play({ id: 'no spaces' }), null];
  assert.deepEqual(storePlays(db, PC, broken), { stored: 0, known: 0, rejected: 5 });
  assert.equal(counted(db).length, 2);

  // the local day and hour, not the UTC ones
  storePlays(db, PC, [play({ title: 'Late', startedAt: Date.UTC(2026, 5, 30, 22, 30), tzOffsetMin: 120 })]);
  const late = db.prepare("SELECT day, hour FROM plays WHERE title = 'Late'").get();
  assert.deepEqual({ ...late }, { day: '2026-07-01', hour: 0 });
}

// ---- duplicates: same artist and title from two devices, starts closer than the track is long ----
{
  const db = openStatsDb(':memory:');
  storePlays(db, PC, [play({ id: 'pc', listenedSec: 60 })]);
  storePlays(db, PHONE, [play({ id: 'ph', startedAt: T0 + 199_000, title: ' TITLE ', listenedSec: 140 })]);
  assert.deepEqual(counted(db).map((r) => r.entry_id), ['ph'], 'the longer listen counts');

  storePlays(db, PHONE, [play({ id: 'later', startedAt: T0 + 600_000 })]);
  storePlays(db, PC, [play({ id: 'edge', startedAt: T0 + 800_000 })]);
  assert.equal(counted(db).length, 3, 'starts exactly one length apart are two listens');
  storePlays(db, PHONE, [play({ id: 'other', startedAt: T0 + 800_000, title: 'Another title' })]);
  assert.equal(counted(db).length, 4, 'another title is another listen');
}
{
  // One device: every listen counts, also a loop with crossfade, where starts are closer than the length.
  const db = openStatsDb(':memory:');
  const loop = (n: number) => T0 + n * 192_000;
  storePlays(db, PC, [0, 1, 2].map((n) => play({ startedAt: loop(n) })));
  assert.equal(counted(db).length, 3);
  // The same loop reported by a second device is matched pair by pair.
  storePlays(db, PHONE, [0, 1, 2].map((n) => play({ startedAt: loop(n) + 2000 })));
  assert.equal(counted(db).length, 3);
}
{
  // The Psysonic entry wins over an imported one, whichever comes first; the length is known from one side only.
  const db = openStatsDb(':memory:');
  const imported = { id: 'lastfm', name: 'Last.fm' };
  takeIn(db, imported, 'lastfm', [play({ id: 'l1', durationSec: undefined, listenedSec: 900, startedAt: T0 + 5000 })]);
  storePlays(db, PC, [play({ id: 'p1' })]);
  takeIn(db, imported, 'lastfm', [play({ id: 'l2', durationSec: undefined, listenedSec: 900, startedAt: T0 + 605_000 })]);
  storePlays(db, PHONE, [play({ id: 'p2', startedAt: T0 + 600_000 })]);
  takeIn(db, imported, 'lastfm', [play({ id: 'l3', durationSec: undefined, startedAt: T0 + 1_500_000 })]);
  assert.deepEqual(counted(db).map((r) => r.entry_id), ['p1', 'p2', 'l3']);
  // a third report of the first listen joins the one that counts
  storePlays(db, PHONE, [play({ id: 'p3', listenedSec: 190 })]);
  assert.deepEqual(counted(db).map((r) => r.entry_id).sort(), ['l3', 'p2', 'p3']);
  assert.equal(db.prepare('SELECT count(*) AS n FROM plays d JOIN plays c ON c.n = d.dup_of WHERE c.dup_of IS NOT NULL').get().n, 0);
}
{
  // A loop on one device takes one listen of the other, the nearest, whichever device reports first.
  const loop = [0, 1, 2, 3].map((n) => play({ id: `loop${n}`, startedAt: T0 + n * 192_000 }));
  const single = play({ id: 'single', startedAt: T0 + 390_000, listenedSec: 100 });
  const reports: [typeof PC, StatsPlay[]][] = [[PC, loop], [PHONE, [single]]];
  for (const order of [reports, reports.toReversed()]) {
    const db = openStatsDb(':memory:');
    for (const [device, plays] of order) storePlays(db, device, plays);
    assert.equal(counted(db).length, 4);
  }
  const db = openStatsDb(':memory:');
  for (const [device, plays] of reports) storePlays(db, device, plays);
  const pair = db.prepare('SELECT c.entry_id FROM plays d JOIN plays c ON c.n = d.dup_of').all();
  assert.deepEqual(pair.map((r) => r.entry_id), ['loop2']);
  // of three more only the first finds a free partner in reach (loop3); the other two count
  storePlays(db, PHONE, [play({ startedAt: T0 + 392_000 }), play({ startedAt: T0 + 394_000 }), play({ startedAt: T0 + 396_000 })]);
  assert.equal(counted(db).length, 6);
}
{
  // Last.fm against Last.fm: double only with the same title and the same start; a loop stays as it was.
  const db = openStatsDb(':memory:');
  const scrobble = (id: string, sec: number) => play({ id, startedAt: T0 + sec * 1000, durationSec: undefined });
  takeIn(db, { id: 'lastfm', name: 'Last.fm' }, 'lastfm', [scrobble('a', 0), scrobble('b', 60), scrobble('c', 120), scrobble('a2', 0)]);
  takeIn(db, { id: 'lastfm-2', name: 'Last.fm' }, 'lastfm', [scrobble('x', 60), scrobble('y', 90)]);
  assert.deepEqual(counted(db).map((r) => r.entry_id), ['a', 'b', 'c', 'y']);
  assert.equal(db.prepare('SELECT count(*) AS n FROM plays').get().n, 6, 'doubles are kept, only marked');
}

// ---- importing a Last.fm history ----
{
  const db = openStatsDb(':memory:');
  let clock = Date.UTC(2026, 5, 1);
  let asked = '';
  const online = new Set([PC.id]);
  const connect = () => createImport({
    db, now: () => clock, apps: { ask: (m) => (asked = (m as { id: string }).id), isConnected: (id) => online.has(id), hasPlayHistory: () => false },
    source: 'lastfm',
  });
  let imports = connect();
  const steps = (name: string, payload = {}) => imports.steps[name](payload) as { ok?: true; error?: string; before?: number };
  const claim = (user = 'listener') => steps('claim', { id: asked, device: PC, user });
  const scrobble = (min: number, over: Partial<StatsPlay> = {}) => {
    const entry = play({ startedAt: T0 + min * 60_000, listenedSec: 0, durationSec: undefined, ...over });
    return { ...entry, id: JSON.stringify([entry.startedAt, entry.artist, entry.title]) };
  };
  const ofDevices = () =>
    db.prepare("SELECT device_id, entry_id, dup_of FROM plays WHERE source = 'psysonic' ORDER BY n").all().map((r) => ({ ...r }));

  storePlays(db, PC, [play({ id: 'p0', artist: 'Band • Guest' }), play({ id: 'p1', startedAt: T0 + 3_600_000 })]);
  storePlays(db, PHONE, [play({ id: 'q0', artist: 'Band • Guest', startedAt: T0 + 60_000, listenedSec: 60 })]);
  const before = overview(db, {});
  const devicesBefore = ofDevices();

  // nobody answers; then the check runs and only counts after the yes
  assert.deepEqual(steps('start'), { ok: true });
  clock += 11_000;
  assert.deepEqual(imports.status(), { state: 'idle', problem: 'no_player', available: true });
  steps('start');
  assert.equal(steps('claim', { id: 'another', device: PC, user: 'listener' }).error, 'import_gone');
  assert.deepEqual(claim(), { ok: true, before: null });
  assert.equal(claim().error, 'import_gone', 'one player gets the job');
  const newest = [scrobble(300), scrobble(60), scrobble(60, { title: 'Another title' })];
  assert.deepEqual(steps('plays', { id: asked, plays: newest, total: 6 }), { ok: true });
  const checking = imports.status();
  assert.ok(checking.state === 'checking' && checking.running);
  assert.deepEqual([checking.received, checking.total, checking.user], [3, 6, 'listener']);
  assert.deepEqual(overview(db, {}), before, 'what is only checked counts nowhere');

  // the player goes away, the hub restarts, and the check goes on where it was
  online.clear();
  const paused = imports.status();
  assert.ok(paused.state === 'checking' && !paused.running);
  online.add(PC.id);
  imports = connect();
  assert.deepEqual(imports.status(), { ...paused, user: 'listener' }, 'a restart forgets nothing');
  const old = asked;
  steps('start');
  assert.deepEqual(claim(), { ok: true, before: T0 + 3_600_000 });
  assert.equal(steps('plays', { id: old, plays: newest }).error, 'import_gone', 'the earlier run cannot go on');
  // Last.fm names the main artist only; an entry without a usable time is left out
  const rest = [...newest.slice(1), scrobble(0), scrobble(-600), scrobble(0, { startedAt: 0 })];
  steps('plays', { id: asked, plays: rest, total: 5, last: true });
  assert.deepEqual(imports.status(), { state: 'ready', user: 'listener', device: 'Desktop', found: 5, known: 2, rejected: 1 });
  assert.equal(steps('start').error, 'not_now');

  // a listen that arrives between check and yes is matched too
  storePlays(db, PHONE, [play({ id: 'q1', startedAt: T0 + 300 * 60_000 + 4000 })]);
  assert.deepEqual(steps('apply'), { ok: true });
  assert.deepEqual(imports.status(), { state: 'done', taken: 2, oldestDay: '2026-05-10' });
  const after = overview(db, {});
  assert.equal(after.totals.plays, before.totals.plays + 1 + 2);
  assert.deepEqual(after.devices.map((d) => d.name).sort(), ['Desktop', 'Last.fm', 'Phone']);
  assert.equal(counted(db).filter((r) => r.source === 'psysonic').length, 3, 'the Psysonic entry always counts');
  assert.equal(steps('start').error, 'not_now', 'once is enough');

  // taken back: the listens of the devices are as they were
  assert.deepEqual(steps('remove'), { ok: true });
  assert.deepEqual(ofDevices().slice(0, 3), devicesBefore);
  assert.equal(db.prepare('SELECT count(*) AS n FROM plays').get().n, 4);
  assert.deepEqual(overview(db, {}).allDevices.map((d) => d.name), ['Desktop', 'Phone']);
  assert.deepEqual(imports.status(), { state: 'idle', problem: undefined, available: true });

  // cancelled, or continued with another account: nothing of the first try stays
  steps('start');
  claim();
  steps('plays', { id: asked, plays: newest });
  steps('start');
  assert.deepEqual(claim('someone-else'), { ok: true, before: null });
  steps('plays', { id: asked, plays: [scrobble(300)] });
  assert.deepEqual(steps('failed', { id: asked, reason: 'sign_in' }), { ok: true });
  const failed = imports.status();
  assert.ok(failed.state === 'checking' && !failed.running && failed.problem === 'sign_in' && failed.received === 1);
  steps('cancel');
  assert.deepEqual(imports.status(), { state: 'idle', problem: undefined, available: true });
  assert.equal(db.prepare('SELECT count(*) AS n FROM plays').get().n, 4);

  // the same user name on another music server is another account; one of a server's addresses is enough
  const [main, lan, other] = ['a', 'b', 'c'].map((c) => c.repeat(64));
  const from = (serverKeys?: string[]) => {
    steps('start');
    return steps('claim', { id: asked, device: PC, user: 'listener', serverKeys }).before;
  };
  const unusable = [scrobble(20, { title: '' }), scrobble(10, { artist: '' })];
  assert.equal(from([main, lan]), null);
  steps('plays', { id: asked, plays: [scrobble(300), ...unusable] });
  steps('plays', { id: asked, plays: [scrobble(300), ...unusable] }); // the answer was lost
  assert.equal(from([lan]), T0 + 300 * 60_000);
  steps('plays', { id: asked, plays: [scrobble(240), scrobble(5, { title: '' })], last: true });
  const ready = imports.status();
  assert.ok(ready.state === 'ready');
  assert.deepEqual([ready.found, ready.rejected], [2, 3], 'each unusable entry counts once');
  steps('cancel');
  assert.equal(from([main]), null);
  steps('plays', { id: asked, plays: [scrobble(300)] });
  assert.equal(from([other]), null, 'nothing of the first server stays');
  steps('plays', { id: asked, plays: [scrobble(200)] });
  assert.equal(from(), null, 'an app that names no server cannot go on either');
  steps('cancel');
}
{
  // Navidrome knows what Psysonic played and maybe what Last.fm has. Each play counts once, whatever comes first.
  const db = openStatsDb(':memory:');
  let asked = '';
  let history = false;
  const apps = { ask: (m: unknown) => (asked = (m as { id: string }).id), isConnected: () => true, hasPlayHistory: () => history };
  const lastfm = createImport({ db, apps, source: 'lastfm' });
  const navidrome = createImport({ db, apps, source: 'navidrome' });
  const known = (i: typeof lastfm) => {
    const s = i.status();
    return s.state === 'ready' ? [s.found, s.known] : s.state;
  };
  const entry = (sec: number, over: Partial<StatsPlay> = {}) =>
    ({ ...play({ startedAt: T0 + sec * 1000, listenedSec: 200, ...over }), id: JSON.stringify([sec, over.title ?? '']) });
  const check = (i: typeof lastfm, plays: unknown[]) => {
    i.steps.start({});
    i.steps.claim({ id: asked, device: PC, user: 'listener' });
    i.steps.plays({ id: asked, plays, last: true });
  };
  const plays = () => counted(db).length;

  assert.deepEqual(navidrome.status(), { state: 'idle', problem: undefined, available: false }, 'no server that has a history');
  history = true;
  assert.deepEqual(navidrome.status(), { state: 'idle', problem: undefined, available: true });

  // Psysonic played the track twice in a row; both services know that, one more play, and one of their own each
  storePlays(db, PC, [play({ id: 'p1' }), play({ id: 'p2', startedAt: T0 + 200_000 })]);
  const loop = [entry(0), entry(200), entry(400)];
  check(lastfm, [...loop, entry(9000, { title: 'Only there' })]);
  check(navidrome, [...loop, entry(9000, { title: 'Only here' })]);
  assert.deepEqual([known(lastfm), known(navidrome), plays()], [[4, 2], [4, 2], 2], 'what waits for a yes hides nothing');

  lastfm.steps.apply({});
  assert.deepEqual([known(navidrome), plays()], [[4, 3], 4], 'the preview follows the other import');
  navidrome.steps.apply({});
  assert.equal(plays(), 5);

  // a listen that Psysonic hands in later takes the entries of both services along
  storePlays(db, PHONE, [play({ id: 'late', startedAt: T0 + 400_000 })]);
  assert.equal(plays(), 5);
  assert.equal(counted(db).filter((r) => r.source === 'psysonic').length, 3);

  // removing one leaves everything the other one knows
  storePlays(db, PC, [play({ id: 'other', title: 'Other' })]);
  lastfm.steps.remove({});
  assert.deepEqual(db.prepare('SELECT title FROM counted').all().map((r) => r.title).sort(), ['Only here', 'Other', ...Array(3).fill(play().title)].sort());
  navidrome.steps.remove({});
  assert.equal(plays(), 4);
  assert.equal(db.prepare("SELECT count(*) AS n FROM plays WHERE source <> 'psysonic'").get().n, 0);

  // without the listen of Psysonic the plays of the removed one count through the other
  const alone = openStatsDb(':memory:');
  const first = createImport({ db: alone, apps, source: 'lastfm' });
  const second = createImport({ db: alone, apps, source: 'navidrome' });
  check(first, loop);
  first.steps.apply({});
  check(second, [...loop, entry(200, { title: play().title })]); // Navidrome holds one play twice
  assert.deepEqual(known(second), [4, 4]);
  second.steps.apply({});
  assert.equal(counted(alone).length, 3);
  first.steps.remove({});
  assert.equal(counted(alone).length, 3, 'three plays in a loop stay three');
}
{
  // Two devices are matched with each other as if the imported entry between them were not there.
  const listens = (db) => {
    storePlays(db, PC, [play({ id: 'a', listenedSec: 100 })]);
    storePlays(db, PHONE, [play({ id: 'b', startedAt: T0 + 150_000 })]);
    return db.prepare("SELECT entry_id, dup_of IS NULL AS counts FROM plays WHERE source = 'psysonic'").all();
  };
  const db = openStatsDb(':memory:');
  takeIn(db, { id: 'lastfm', name: 'Last.fm' }, 'lastfm', [play({ id: 'l', startedAt: T0 + 140_000 })]);
  assert.deepEqual(listens(db), listens(openStatsDb(':memory:')));
  assert.deepEqual(counted(db).map((r) => r.entry_id), ['b']);
}

// ---- the overview's numbers ----
assert.equal(longestStreak(['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-05']), 3);
assert.equal(longestStreak([]), 0);
assert.equal(eddington([5, 1, 3, 3, 9]), 3);
assert.equal(eddington([]), 0);
{
  const db = openStatsDb(':memory:');
  const at = (month: number, day: number, n: number) => Date.UTC(2026, month - 1, day, 12, n * 5);
  const many = (count: number, month: number, day: number, over: Partial<StatsPlay>) =>
    Array.from({ length: count }, (_, n) => play({ startedAt: at(month, day, n), ...over }));
  storePlays(db, PC, [
    ...Array.from({ length: 8 }, (_, n) => play({ artist: 'Old Band', album: 'Old Album', startedAt: Date.UTC(2024, 0, 1 + n, 12) })),
    ...many(12, 1, 5, { artist: 'Band A', title: 'One' }), ...many(10, 1, 6, { artist: 'Band B' }), ...many(2, 1, 7, { artist: 'Band C' }),
    ...many(12, 2, 5, { artist: 'Band A', title: 'One' }), ...many(9, 2, 6, { artist: 'Band B' }),
    ...many(3, 3, 5, { artist: 'Band A', title: 'One' }), ...many(4, 3, 6, { artist: 'Band B' }),
  ]);
  storePlays(db, PHONE, [...many(30, 2, 7, { artist: 'Band C' }), ...many(21, 3, 8, { artist: 'Band D' })]);
  const now = new Date('2026-05-01T12:00:00Z');
  const all = overview(db, {}, now);
  assert.deepEqual([all.year, all.years], [2026, [2024, 2026]]);
  assert.deepEqual(all.totals, { listenedSec: 103 * 180, plays: 103, tracks: 4, days: 9, longestStreak: 3 });
  assert.deepEqual(all.top.artists[0], { name: 'Band C', plays: 32 });
  assert.deepEqual(all.records.biggestDay, { day: '2026-02-07', plays: 30 });
  assert.deepEqual(all.records.biggestJump, { artist: 'Band C', places: 2, month: 2 });
  assert.deepEqual(all.records.oddestMonth, { month: 3 });
  assert.deepEqual(all.records.longestBreak, { artist: 'Band A', days: 31 });
  assert.equal(all.records.eddington, 6);
  assert.equal(all.hours.reduce((a, b) => a + b), 103);
  assert.deepEqual(all.devices.map((d) => [d.name, d.plays]), [['Desktop', 52], ['Phone', 51]]);
  assert.deepEqual(all.forgotten.map((f) => [f.title, f.lastDay]), [['Old Album', '2024-01-08']]);

  assert.deepEqual([all.recent.length, all.recent[0].artist, all.recent[0].device], [10, 'Band D', 'Phone']);
  assert.equal(overview(db, { year: 2024 }, now).recent[0].artist, 'Band D', 'the newest listens, whatever the year');
  assert.equal(overview(db, { device: PC.id }, now).recent[0].artist, 'Band B');

  const phone = overview(db, { device: PHONE.id }, now);
  assert.deepEqual([phone.years, phone.totals.plays, phone.allDevices.length], [[2026], 51, 2]);
  assert.equal(overview(db, { year: 1999 }, now).year, 2026);
  const empty = overview(openStatsDb(':memory:'), {}, now);
  assert.deepEqual([empty.years, empty.totals.plays, empty.records], [[], 0, { eddington: 0 }]);
}

// ---- the history for Psysonic: all devices together, counted like Psysonic counts its own ----
assert.deepEqual(sessions([]), { count: 0, longestSec: 0 });
{
  const db = openStatsDb(':memory:');
  const at = (hour: number, minute: number, day = 10) => Date.UTC(2026, 2, day, hour, minute);
  const song = (startedAt: number, over: Partial<StatsPlay> = {}) => play({ startedAt, tzOffsetMin: 0, completion: 'full', genre: 'Rock', ...over });
  storePlays(db, PC, [
    song(Date.UTC(2025, 5, 1, 12), { artist: 'Band A' }),
    song(at(20, 0), { artist: 'Band A', title: 'One' }),
    song(at(20, 5), { artist: 'Band A', title: 'Two', completion: 'partial', listenedSec: 60 }),
  ]);
  storePlays(db, PHONE, [
    song(at(20, 0) + 5000, { artist: 'Band A', title: 'One' }), // the same listen, reported twice
    song(at(21, 0), { artist: 'Band B', title: 'Three' }),
    song(at(9, 0, 11), { artist: 'Band B', title: 'Three', genre: undefined }),
  ]);
  const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v));
  const year = plain(historyYear(db, 2026));
  assert.deepEqual(year.summary, {
    totalListenedSec: 600, sessionCount: 3, trackPlayCount: 4, uniqueTrackCount: 3, listeningDayCount: 2, fullCount: 3, partialCount: 1,
  });
  assert.deepEqual(year.heatmap, [{ date: '2026-03-10', trackPlayCount: 3 }, { date: '2026-03-11', trackPlayCount: 1 }]);
  assert.deepEqual(year.bounds, { minYear: 2025, maxYear: 2026 });
  assert.deepEqual(plain(historyYear(openStatsDb(':memory:'), 2026)).bounds, { minYear: null, maxYear: null });

  assert.deepEqual(historyDays(db, 2).map((d) => [d.date, d.trackPlayCount, d.sessionCount]), [['2026-03-11', 1, 1], ['2026-03-10', 3, 2]]);
  assert.deepEqual(historyDay(db, '2026-03-10').tracks.map((t) => t.title), ['Three', 'Two', 'One']);
  assert.equal(historyDay(db, 'nonsense').tracks.length, 0);

  const recap = plain(historyRecap(db, 2026));
  assert.deepEqual(recap.topArtists.map((a) => [a.name, a.listenedSec, a.playCount]), [['Band B', 360, 2], ['Band A', 240, 2]]);
  assert.deepEqual([recap.topArtistTracks[0].name, recap.topArtistSessionCount], ['Three', 2]);
  assert.deepEqual(recap.topGenres, [{ name: 'Rock', secondary: null, listenedSec: 420, playCount: 3 }]);
  assert.deepEqual([recap.newArtistCount, recap.longestSessionSec, recap.totalListenedSec], [1, 240, 600]);
  assert.deepEqual(recap.busiestDay, { date: '2026-03-10', listenedSec: 420, playCount: 3 });
  const nothing = plain(historyRecap(db, 2020));
  assert.deepEqual([nothing.topArtists, nothing.busiestDay, nothing.topArtistSessionCount], [[], null, 0]);
}

// ---- the nerd corner: single findings over all years ----
{
  const found = async (db, device?: string) => JSON.parse(JSON.stringify(await nerd(db, device, new Date('2026-06-15T12:00:00Z'))));
  const at = (day: string, n = 0) => Date.parse(`${day}T12:00:00Z`) + n * 300_000;
  const run = (count: number, day: string, over: Partial<StatsPlay>) => Array.from({ length: count }, (_, n) => play({ startedAt: at(day, n), ...over }));
  assert.deepEqual((await found(openStatsDb(':memory:'))), {});

  const db = openStatsDb(':memory:');
  storePlays(db, PC, [
    ...run(3, '2024-01-10', { artist: 'Band A', title: 'One', album: 'Old', year: 1984 }),
    ...run(3, '2025-06-10', { artist: 'Band A', title: 'One', album: 'Old', year: 1984 }),
    ...run(1, '2025-12-24', { artist: 'Band A', title: 'One', album: 'Old', year: 1984 }), // after the date compared with
    ...run(4, '2026-03-02', { artist: 'Band B', title: 'Two', album: 'New', year: 2026 }),
    ...run(4, '2026-03-08', { artist: 'Band B', title: 'Two', album: 'New', year: 2026, listenedSec: 30 }),
    ...run(1, '2026-03-09', { artist: 'Band B', title: 'Two', album: 'New', year: 2026 }), // the eighth day
    ...run(2, '2026-06-01', { artist: 'Band A', title: 'Three', album: 'Untagged' }),
    ...run(1, '2026-06-02', { artist: 'Band C', title: 'Four', album: 'Broken', year: 1000 }),
  ]);
  assert.deepEqual((await found(db)), {
    artistOfMonth: { artist: 'Band A', month: '2026-06', plays: 2 },
    yearCompared: { change: (4 * 180 + 4 * 30 + 4 * 180) / (3 * 180) - 1, previousYear: 2025 },
    race: { artist: 'Band B', since: '2026-03' },
    lifeline: { artist: 'Band A', first: '2024-01-10', last: '2026-06-01' },
    days: { days: 8, firstYear: 2024 },
    everyYear: { artists: 1 },
    binge: { artist: 'Band B', plays: 8, lastDay: '2026-03-08' },
    loop: { title: 'Two', artist: 'Band B', times: 9 },
    comeback: { artist: 'Band A', days: 517 },
    clock: { weekday: 1, hour: 12, hours: Array.from({ length: 24 }, (_, h) => (h === 12 ? 7 : 0)) },
    skipped: { title: 'Two', artist: 'Band B', skipped: 4, plays: 9 },
    decade: { decade: 2020, share: 9 / 16, decades: [7, 0, 0, 0, 9] },
    discoveryAge: { years: 20 },
    eddington: 3,
  });
  assert.deepEqual((await found(db, PHONE.id)), {});

  // the whole reports behind them
  const now = new Date('2026-06-15T12:00:00Z');
  const whole = async (name: StatsNerdReport, from = db) => JSON.parse(JSON.stringify(await nerdReport(from, name, undefined, now)));
  assert.deepEqual((await whole('artistOfMonth')).map((m) => [m.month, m.artist, m.plays]), [
    ['2026-06', 'Band A', 2], ['2026-03', 'Band B', 9], ['2025-12', 'Band A', 1], ['2025-06', 'Band A', 3], ['2024-01', 'Band A', 3],
  ]);
  const compared = (await whole('yearCompared'));
  assert.deepEqual([compared.year, compared.now[2], compared.now[5], compared.before[5], compared.before[11]], [2026, 1020, 540, 540, 180]);
  assert.deepEqual((await whole('race')), [{ artist: 'Band A', since: '2024-01', to: '2026-03' }, { artist: 'Band B', since: '2026-03' }]);
  assert.deepEqual((await whole('lifeline')).map((l) => l.artist), ['Band A', 'Band B']);
  assert.deepEqual((await whole('days')), [{ year: 2024, days: 1 }, { year: 2025, days: 2 }, { year: 2026, days: 5 }]);
  assert.deepEqual((await whole('everyYear')), [{ artist: 'Band A', plays: 9 }]);
  assert.deepEqual((await whole('binge')).map((b) => [b.artist, b.plays]), [['Band B', 8], ['Band A', 3], ['Band C', 1]]);
  assert.deepEqual((await whole('loop')).map((l) => [l.title, l.times]), [['Two', 9], ['One', 7]]);
  assert.deepEqual((await whole('comeback')), [{ artist: 'Band A', days: 517, back: '2025-06-10' }]);
  assert.deepEqual((await whole('clock')).map((hours) => hours[12]), [4, 7, 4, 4, 0, 0, 0]);
  assert.deepEqual((await whole('skipped')), [{ title: 'Two', artist: 'Band B', skipped: 4, plays: 9 }]);
  assert.deepEqual((await whole('decade')).map((d) => d.plays), [7, 0, 0, 0, 9]);
  assert.deepEqual((await whole('discoveryAge')).map((a) => a.albums), [1, 0, 0, 0, 0, 1]);
  assert.deepEqual((await whole('numbers')), { next: 4, days: 2 });
  const none = openStatsDb(':memory:');
  assert.deepEqual([(await whole('days', none)), (await whole('race', none)), (await whole('numbers', none))], [[], [], { next: 1, days: 0 }]);

  const many = openStatsDb(':memory:');
  const mixed = (count: number, artists: number, day: string) =>
    Array.from({ length: count }, (_, n) => play({ artist: `Band ${n % artists}`, startedAt: at(day, n) }));
  storePlays(many, PC, [...mixed(100, 20, '2026-01-05'), ...mixed(250, 30, '2026-02-05'), ...mixed(99, 60, '2026-03-05')]);
  assert.deepEqual((await found(many)).curiosity, { month: '2026-02', artists: 30, months: [20, 30] });
  assert.deepEqual((await whole('curiosity', many)), [{ month: '2026-01', artists: 20 }, { month: '2026-02', artists: 30 }]);
  assert.equal((await found(many)).everyYear, undefined, 'one year says nothing about every year');

  // A long history is read in pages, and the hub answers everything else in between. Many starts are the same here.
  const long = openStatsDb(':memory:');
  storePlays(long, PC, Array.from({ length: 2500 }, (_, n) => play({ artist: `Band ${n % 2}`, startedAt: at('2026-01-05') + Math.floor(n / 900) })));
  let turns = 0;
  const count = () => void (turns++, (ticking = setImmediate(count)));
  let ticking = setImmediate(count);
  const { binge, days } = await nerd(long);
  clearImmediate(ticking);
  assert.deepEqual([binge.plays, days.days], [1250, 1]);
  assert.ok(turns >= 2, 'nothing else had its turn while the findings were worked out');
}

// ---- backups: once a day, seven stay, and a restored one brings everything back ----
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-stats-'));
process.once('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
{
  const db = openStatsDb(dir);
  const backups = createBackups({ db, dataDir: dir });
  assert.equal(await backups.makeIfDue(new Date(2026, 0, 1, 12)), false, 'nothing to back up yet');
  storePlays(db, PC, [play({ id: 'x1' }), play({ id: 'x2', startedAt: T0 + 900_000 })]);
  storePlays(db, PHONE, [play({ id: 'x3', startedAt: T0 + 3000 })]);
  for (let day = 1; day <= 9; day++) assert.equal(await backups.makeIfDue(new Date(2026, 0, day, 12)), true);
  assert.equal(await backups.makeIfDue(new Date(2026, 0, 9, 20)), false, 'once a day');
  assert.equal(await backups.makeIfDue(new Date(2026, 0, 10, 3)), false, 'not before 04:00');
  assert.equal(await backups.makeIfDue(new Date(2026, 0, 12, 3)), true, 'a missed day is made up for at once');
  assert.deepEqual(backups.list().map((b) => b.name.slice(6, 16)), [
    '2026-01-12', '2026-01-09', '2026-01-08', '2026-01-07', '2026-01-06', '2026-01-05', '2026-01-04',
  ]);

  const before = overview(db, {});
  const epoch = epochOf(db);
  storePlays(db, PC, [play({ id: 'x4', title: 'Later' })]);
  const work = path.join(dir, 'work.tmp');
  assert.deepEqual(await restoreFrom(db, backups.fileOf('stats-2026-01-12.db'), work), { plays: 3, rejected: 0 });
  assert.deepEqual(overview(db, {}), before);
  assert.equal(before.totals.plays, 2);
  assert.notEqual(epochOf(db), epoch, 'devices learn that the hub may miss listens');
  assert.equal(backups.fileOf('../stats.db'), null);

  // a file that is no backup changes nothing
  const junk = path.join(dir, 'junk.db');
  fs.writeFileSync(junk, 'not a database');
  await assert.rejects(restoreFrom(db, junk, work));
  assert.deepEqual(overview(db, {}), before);

  // nor does one of a newer hub: its columns may mean something else
  const file = path.join(dir, 'changed.db');
  const change = (sql: string) => {
    fs.copyFileSync(backups.fileOf('stats-2026-01-12.db'), file);
    const copy = new DatabaseSync(file);
    copy.exec(sql);
    copy.close();
  };
  change('PRAGMA user_version = 2');
  await assert.rejects(restoreFrom(db, file, work), /newer_backup/);
  assert.deepEqual(overview(db, {}), before);

  // what cannot be used is counted: a listen without a title, and one of a device the file does not know
  change("UPDATE plays SET title = '' WHERE entry_id = 'x1'; UPDATE plays SET device_id = 'unknown' WHERE entry_id = 'x2'");
  assert.deepEqual(await restoreFrom(db, file, work), { plays: 1, rejected: 2 });

  // everything else goes on in the meantime, and the way back to fast queries is complete
  storePlays(db, PC, Array.from({ length: 700 }, (_, n) => play({ id: `m${n}`, startedAt: T0 + n * 300_000 })));
  await backups.makeToday(new Date(2026, 0, 13));
  let turns = 0;
  const count = () => void (turns++, (ticking = setImmediate(count)));
  let ticking = setImmediate(count);
  const queries: string[] = [];
  const { prepare } = DatabaseSync.prototype;
  DatabaseSync.prototype.prepare = function (sql, ...rest) {
    queries.push(sql);
    return prepare.call(this, sql, ...rest);
  };
  assert.equal((await restoreFrom(db, backups.fileOf('stats-2026-01-13.db'), work)).plays, 701);
  DatabaseSync.prototype.prepare = prepare;
  clearImmediate(ticking);
  assert.ok(turns >= 3, 'nothing else had its turn during the restore');
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE name LIKE 'plays_%'").get().n, 6);
  assert.equal(fs.existsSync(work), false);

  // reading the backup piece by piece never sorts it: with a long history that would take minutes
  const reading = queries.filter((sql) => /AND n > \? ORDER BY n LIMIT/.test(sql));
  assert.equal(reading.length, 1);
  const plan = db.prepare(`EXPLAIN QUERY PLAN ${reading[0]}`).all(PC.id, 'psysonic', 0).map((step) => String(step.detail));
  assert.ok(!plan.some((step) => step.includes('TEMP B-TREE')), plan.join('; '));
  db.close();
}

// ================= a real hub =================
const TOKEN = 'device-token-stats-1234567890';
const PORT = 5593;
const data = path.join(dir, 'data');
fs.mkdirSync(data);
const start = async (dataDir: string) => {
  const srv = spawn('node', ['server/index.ts'], {
    env: { ...process.env, PORT: String(PORT), HUB_TOKEN: TOKEN, HUB_DATA_DIR: dataDir, HUB_USER: '', HUB_PASSWORD: '', HUB_UPDATE_CHECK: 'off' },
  }) as TestProc;
  process.once('exit', () => srv.kill());
  await new Promise<void>((r) => srv.stdout.on('data', (d) => String(d).includes('listening') && r()));
  return srv;
};
const stop = (srv: TestProc) => new Promise((r) => { srv.once('exit', r); srv.kill(); });
const signedIn = { authorization: `Bearer ${TOKEN}` };
const get = (route: string, headers = signedIn) => fetch(`http://127.0.0.1:${PORT}/stats/${route}`, { headers });
const post = (route: string, payload: unknown, headers: Record<string, string> = signedIn) =>
  fetch(`http://127.0.0.1:${PORT}/stats/${route}`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(payload),
  });

// work files of a hub that was stopped half way go at the start, everything else stays
const left = `stats-${crypto.randomUUID()}.tmp`;
const stale = ['', '-journal', '-wal', '-shm'].map((end) => left + end);
const others = [`${left}.txt`, `my-${left}`, 'stats-notes.tmp', 'stats-2026-01-01.db', `stats-${crypto.randomUUID()}.db`];
for (const name of [...stale, ...others]) fs.writeFileSync(path.join(data, name), 'x');
let srv = await start(data);
const inData = fs.readdirSync(data);
assert.deepEqual(stale.filter((name) => inData.includes(name)), []);
assert.deepEqual(others.filter((name) => !inData.includes(name)), []);
for (const name of others) fs.rmSync(path.join(data, name));
assert.equal((await get('status', { authorization: '' })).status, 401);
assert.equal((await post('plays', {}, { authorization: 'Bearer wrong-token-000000' })).status, 401);
const first = await body(await get('status'));
assert.deepEqual([first.available, first.plays], [true, 0]);
assert.equal((await get('nerd/report?name=unknown')).status, 400);
assert.equal((await get('nerd/report?name=toString')).status, 400);
const upload = { device: PC, epoch: first.epoch, plays: [play({ id: 'h1' }), play({ id: 'h2', startedAt: T0 + 900_000 })] };
const sent = await post('plays', upload);
assert.equal(sent.headers.get('access-control-allow-origin'), '*');
assert.deepEqual(await body(sent), { ok: true, epoch: first.epoch, stored: 2, known: 0, rejected: 0 });
assert.equal((await body(await post('plays', upload))).known, 2);
assert.equal((await post('plays', { ...upload, epoch: 'another' })).status, 409);
assert.equal((await post('plays', { plays: [] })).status, 400);

const file = Buffer.from(await (await get('backup')).arrayBuffer());
assert.equal(file.subarray(0, 15).toString(), 'SQLite format 3');
assert.equal((await post('delete', {})).status, 400);
assert.equal((await post('delete', { confirm: true })).status, 200);
const emptied = await body(await get('status'));
assert.deepEqual([emptied.plays, emptied.epoch, emptied.backups], [0, first.epoch, []]);
const restored = await fetch(`http://127.0.0.1:${PORT}/stats/restore`, {
  method: 'POST', headers: { ...signedIn, 'content-type': 'application/vnd.sqlite3' }, body: file,
});
assert.deepEqual(await body(restored), { ok: true, plays: 2, rejected: 0 });
assert.equal((await post('restore', { name: 'stats-2000-01-01.db' })).status, 404);
await stop(srv);

// a check over HTTP: asked over the WebSocket, answered with the device token
srv = await start(data);
const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
const next = (type: string) => new Promise<{ id: string }>((r) => {
  ws.addEventListener('message', (e) => { const m = JSON.parse(String(e.data)); if (m.t === type) r(m); });
});
ws.addEventListener('open', () => ws.send(JSON.stringify({ t: 'hello', v: 1, token: TOKEN, deviceId: PC.id, name: 'Desktop', kind: 'desktop' })));
await next('welcome');
const ask = next('stats-import');
assert.equal((await post('import/lastfm/start', {})).status, 200);
const { id: runId } = await ask;
assert.deepEqual(await body(await post('import/lastfm/claim', { id: runId, device: PC, user: 'listener' })), { ok: true, before: null });
assert.equal((await post('import/lastfm/plays', { id: runId, plays: 'none' })).status, 400);
assert.equal((await post('import/lastfm/plays', { id: runId, plays: [play({ title: 'Imported' })], last: true })).status, 200);
assert.equal((await body(await get('import'))).lastfm.state, 'ready');
assert.equal((await post('import/lastfm/apply', {})).status, 200);
assert.deepEqual((await body(await get('import'))).lastfm, { state: 'done', taken: 1, oldestDay: '2026-05-10' });
assert.equal((await post('import/lastfm/remove', {})).status, 200);
assert.equal((await post('import/lastfm/plays', { id: runId, plays: [] })).status, 409);
ws.close();
await stop(srv);

srv = await start(data);
const again = await body(await get('overview?year=2026'));
assert.equal(again.totals.plays, 2, 'listens survive a restart');
assert.deepEqual(fs.readdirSync(data).filter((f) => f.endsWith('.tmp')), []);
await stop(srv);

srv = await start('');
assert.deepEqual(await body(await get('status')), { available: false });
assert.equal((await post('plays', upload)).status, 409);
await stop(srv);

console.log('stats: all tests passed');
process.exit(0);
