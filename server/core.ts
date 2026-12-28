// Hub core: devices, playback state, transfers, commands, shared settings and cover art.
// Transport-agnostic: the WebSocket server and the REST API both call into this.
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';

import type { WebSocket } from 'ws';

import type { Device, DeviceKind, PlayerState, QueueTrack, QueueWindow, RelayedState, RoomInfo, SyncCategory, UpdateInfo } from '../shared/protocol.ts';
import { PROTOCOL } from '../shared/protocol.ts';
import type { Room } from './rooms.ts';
import { cleanServerName, groupRooms, numberSameNames } from './rooms.ts';

export { PROTOCOL };

type Json = Record<string, unknown>;
type CleanArgs = Record<string, unknown> | null;

interface DeviceEntry {
  castFrom?: string;
  /** Hash of the receiver's Cast device ID: the same receiver announced by several phones has the same one (docs/PROTOCOL.md). */
  castId?: string;
  ws: WebSocket;
  name: string;
  kind: DeviceKind;
  server: string[];
  /** The name the user gave this music server in the app (names the device's room). */
  serverName?: string;
  /** The music server hands out this user's listening history, and the app can read it. */
  playHistory?: boolean;
  state: (PlayerState & { ts: number }) | null; // the latest state THIS device reported
  queue: QueueWindow | null; // the latest queue window THIS device reported
}
interface Cover { trackId: string; mime: string; buf: Buffer; etag: string }
/** A room's playback: its active device, the state that device reported and the cover it uploaded. */
interface RoomState { activeId: string | null; lastState: RelayedState | null; cover: Cover | null }
interface PendingTransfer {
  to: string;
  prevId: string | null;
  timer: NodeJS.Timeout;
  finish: () => void;
  /** Cancel the transfer and tell whoever asked. `resume`: the old device plays on where it was. */
  abort: (reason: string, resume?: boolean) => void;
}
export interface ApiResult { status: number; [key: string]: unknown }
export interface HubOptions {
  dataDir?: string;
  maxDevices?: number;
  serverCheck?: boolean;
  yieldTimeoutMs?: number;
  /** How long a Cast receiver may take to report playing before it gets its takeover once more (docs/PROTOCOL.md). */
  castRetryMs?: number;
}

/** Measured: a Cast receiver reports playing 2.6 to 4 s after its takeover; the app gives up after 20 s. */
export const CAST_RETRY_MS = 8000;

/** Drops keys whose value is undefined, so they are never stored or relayed. */
export function dropUndefined<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
  return o;
}


// Settings sync, in opt-in categories (toggled from the web page).
export const CATALOG: SyncCategory[] = [
  { id: 'playback', label: 'Playback', desc: 'Crossfade, AutoDJ, gapless, fades, infinite queue and shuffle behaviour', def: true },
  { id: 'loudness', label: 'Volume normalization', desc: 'ReplayGain and loudness settings, so every device sounds equally loud', def: true },
  { id: 'lyrics', label: 'Lyrics', desc: 'Lyrics sources and display options', def: false },
  { id: 'appearance', label: 'Appearance', desc: 'Theme (any theme installed on both devices; otherwise a device keeps its own), display options, fullscreen player and seekbar style, window button style. Interface scale, font, card grid size and the custom title bar are never shared', def: false },
  { id: 'eq', label: 'Equalizer', desc: 'Bands, pre-gain and custom presets. Headphones and speakers often need different EQ, so this is off by default', def: false },
  { id: 'keybindings', label: 'In-app keybindings', desc: 'Keyboard shortcuts inside the app', def: false },
];
const DEFAULT_CONFIG = Object.freeze(Object.fromEntries(CATALOG.map((c) => [c.id, c.def])));
const isCategory = (v: unknown): v is string => typeof v === 'string' && Object.hasOwn(DEFAULT_CONFIG, v); // NOT `in`: "__proto__" and "constructor" are `in` every object
const nullObj = <T,>(src: Record<string, T> = {}): Record<string, T> => Object.assign(Object.create(null), src); // no prototype to poison

const COVER_MAX_BYTES = 1024 * 1024;
// A Map, not an object: a client-supplied type like "__proto__" must never resolve to a function.
const COVER_TYPES = new Map<string, (b: Buffer) => boolean>([
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/png', (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47],
  ['image/webp', (b) => b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP'],
]);

/** Opaque hashes of "music server + account" a device reports (see docs/PROTOCOL.md). */
export const cleanServerKeys = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string' && /^[a-f0-9]{8,64}$/.test(k)).slice(0, 4) : [];
const serversMatch = (a: string[] | undefined, b: string[] | undefined) => !a?.length || !b?.length || a.some((k) => b.includes(k)); // unknown = compatible

const ACTIONS = new Set(['play', 'pause', 'toggle', 'next', 'prev', 'seek', 'volume', 'shuffle', 'repeat', 'playItem']);

export function createHub({
  dataDir = '',
  maxDevices = 16,
  serverCheck = true,
  yieldTimeoutMs = 10_000,
  castRetryMs = CAST_RETRY_MS,
}: HubOptions = {}) {
  /** 'change' events: 'devices' | 'state' | 'cover' | 'config' (used by the SSE stream). */
  const events = new EventEmitter();
  events.setMaxListeners(100);

  const devices = new Map<string, DeviceEntry>();
  const followers = new Set<string>();
  const capable = new Set<string>();
  let pending: PendingTransfer | null = null; // in-flight transfer
  let lastTakeover: { to: string; by: string } | null = null; // the transfer that was just handed to a device
  /** A target that was handed the queue and has not reported playing yet (it loads): see supersedeTransfer. */
  let starting: { to: string; by: string; overruled: boolean; timer: ReturnType<typeof setTimeout> } | null = null;
  /**
   * A Cast receiver that was handed the queue and has not reported playing yet: it connects (`connecting` in the
   * device list). Right after the phone selects the receiver, Android can lose it for a moment and fall back to the
   * phone, which ends the cast; the same takeover a little later usually works.
   */
  let castRetry: { to: string; timer: ReturnType<typeof setTimeout> } | null = null;
  const endCastRetry = () => {
    if (castRetry) clearTimeout(castRetry.timer);
    castRetry = null;
  };
  const endStarting = () => {
    if (starting) clearTimeout(starting.timer);
    starting = null;
  };

  // ---- rooms: one per music server + account, each with its own playback (docs/PROTOCOL.md, "Rooms") ----
  let rooms: Room[] = [];
  const roomOfDevice = new Map<string, string>(); // player id -> room id (web remotes have none)
  const roomStates = new Map<string, RoomState>(); // by room id; kept after a room empties, for reconnects
  let lastStartedRoom: string | null = null; // the room of the device that started playing last
  const roomState = (roomId: string | undefined): RoomState => {
    if (!roomId) return { activeId: null, lastState: null, cover: null }; // a web remote: no playback of its own
    let r = roomStates.get(roomId);
    if (!r) roomStates.set(roomId, (r = { activeId: null, lastState: null, cover: null }));
    return r;
  };
  const roomStateOf = (id: string) => roomState(roomOfDevice.get(id));
  /** The active device of `id`'s room. */
  const activeOf = (id: string) => roomStateOf(id).activeId;
  /** The room web remotes and the REST API show when none is named: where playback started last. */
  const defaultRoom = (): string | null =>
    (lastStartedRoom && rooms.some((r) => r.id === lastStartedRoom) ? lastStartedRoom : listedRooms()[0]?.id) ?? null;

  /** Regroup the players into rooms (after a join, a leave or a server change) and carry each room's playback over. */
  function regroup() {
    const players = [...devices].filter(([, d]) => d.kind !== 'web').map(([id, d]) => ({ id, server: d.server, serverName: d.serverName }));
    const leaderBefore = new Map([...followers].map((f) => [f, activeOf(f)]));
    const roomBefore = new Map(roomOfDevice);
    rooms = groupRooms(players, serverCheck);
    roomOfDevice.clear();
    for (const r of rooms) for (const m of r.members) roomOfDevice.set(m, r.id);
    for (const r of rooms) roomStates.set(r.id, carriedState(r, roomBefore));
    for (const f of followers) if (activeOf(f) !== leaderBefore.get(f)) removeFollower(f);
    // forget rooms nobody has been in for a while (they are kept for devices that reconnect)
    for (const id of [...roomStates.keys()].slice(0, Math.max(0, roomStates.size - 64))) {
      if (!rooms.some((r) => r.id === id)) roomStates.delete(id);
    }
  }
  /** A room's playback after regrouping: its own, or the one its members brought along (the playing one first). */
  function carriedState(room: Room, roomBefore: Map<string, string>): RoomState {
    const own = roomStates.get(room.id);
    const brought = [...new Set(room.members.map((m) => roomBefore.get(m)))]
      .filter((id): id is string => !!id && id !== room.id)
      .map((id) => roomStates.get(id));
    const live = [own, ...brought].filter((s): s is RoomState => !!s?.activeId && room.members.includes(s.activeId));
    const pick = live.find((s) => s.lastState?.playing) ?? live[0] ?? own;
    if (!pick) return { activeId: null, lastState: null, cover: null };
    if (pick === own && (!own.activeId || room.members.includes(own.activeId))) return own;
    const copy = { ...pick };
    if (copy.activeId && !room.members.includes(copy.activeId)) copy.activeId = null;
    return copy;
  }
  /** Rooms with at least one listed player (a hidden copy of a Cast receiver does not make a room appear). */
  function listedRooms(): Room[] {
    const hidden = duplicateCasts();
    return numberSameNames(rooms.filter((r) => r.members.some((m) => !hidden.has(m))).map(({ n: _n, ...r }) => r));
  }
  const roomList = (): RoomInfo[] =>
    listedRooms().map(({ id, name, n }) => {
      const active = roomStates.get(id)?.activeId;
      return { id, ...(name ? { name } : {}), ...(n ? { n } : {}), active: active && devices.has(active) ? active : null };
    });
  const roomExists = (roomId: string) => rooms.some((r) => r.id === roomId);
  /** Every room's latest state, for web remotes. */
  const allStates = () =>
    Object.fromEntries(rooms.flatMap((r) => { const s = roomStates.get(r.id)?.lastState; return s ? [[r.id, s]] : []; }));
  /** Send to the players of a room and to every web remote (they show any room). */
  const broadcastRoom = (roomId: string, msg: unknown, exceptId?: string) => {
    for (const [id, d] of devices) if (id !== exceptId && (d.kind === 'web' || roomOfDevice.get(id) === roomId)) send(d.ws, msg);
  };
  const sendRoomState = (roomId: string, exceptId?: string) => {
    const s = roomStates.get(roomId)?.lastState;
    if (s) broadcastRoom(roomId, { t: 'state', state: s, room: roomId }, exceptId);
  };

  // ---- shared settings (persisted when a data dir is set) ----
  const settingsFile = dataDir ? path.join(dataDir, 'settings.json') : '';
  const sharedSettings = nullObj<Json>();
  const syncConfig = nullObj<boolean>(DEFAULT_CONFIG);
  if (settingsFile) {
    try {
      const raw = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
      if (raw && raw.version === 2) {
        for (const k of Object.keys(raw.settings ?? {})) if (isCategory(k)) sharedSettings[k] = raw.settings[k];
        for (const k of Object.keys(raw.config ?? {})) if (isCategory(k)) syncConfig[k] = raw.config[k] === true;
      } else if (raw && typeof raw === 'object') {
        sharedSettings.playback = raw; // first-generation file: flat playback settings
      }
    } catch { /* first run */ }
  }

  let saveTimer: NodeJS.Timeout | undefined;
  const saveSettings = () => {
    if (!settingsFile) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        fs.mkdirSync(dataDir, { recursive: true });
        const tmp = `${settingsFile}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify({ version: 2, settings: sharedSettings, config: syncConfig }));
        fs.renameSync(tmp, settingsFile);
      } catch (e) { console.error('could not save settings:', (e as Error).message); }
    }, 500);
  };
  const cleanValue = (v: unknown): Json | null => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    if (Object.keys(v).length > 200) return null;
    const json = JSON.stringify(v);
    return json.length <= 64 * 1024 ? JSON.parse(json) : null;
  };

  // ---- what devices may tell us: only known fields, bounded in size and range ----
  const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.slice(0, max) : undefined);
  const finite = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);
  /** A device's reported state, reduced to the fields we use (the rest is dropped, never stored or relayed). */
  function cleanState(raw: unknown): PlayerState | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const s = raw as Json;
    const out: PlayerState = {
      trackId: str(s.trackId), title: str(s.title, 300), artist: str(s.artist, 300), album: str(s.album, 300),
      albumId: str(s.albumId), artistId: str(s.artistId), coverArt: str(s.coverArt),
      durationSec: finite(s.durationSec, 0, 1e6), positionSec: finite(s.positionSec, 0, 1e6), volume: finite(s.volume, 0, 1),
      playing: typeof s.playing === 'boolean' ? s.playing : undefined,
      shuffle: typeof s.shuffle === 'boolean' ? s.shuffle : undefined,
      repeat: s.repeat === 'off' || s.repeat === 'all' || s.repeat === 'one' ? s.repeat : undefined,
    };
    return dropUndefined(out);
  }
  const QUEUE_MAX_TRACKS = 300;
  /**
   * A window of a device's queue: `tracks` start at absolute position `offset`, `index` is the
   * current track's absolute position, `total` the full queue length.
   */
  function cleanQueue(raw: unknown): QueueWindow | null {
    const q = raw as Json | null;
    if (!q || typeof q !== 'object' || !Array.isArray(q.tracks)) return null;
    const total = finite(q.total, 0, 1e6) ?? q.tracks.length;
    const offset = Math.floor(finite(q.offset, 0, total) ?? 0);
    const index = Math.floor(finite(q.index, -1, total) ?? -1);
    const tracks: QueueTrack[] = [];
    for (const tr of (q.tracks as Json[]).slice(0, QUEUE_MAX_TRACKS)) {
      // Stop at the first bad entry: skipping it would shift every later track to the wrong position.
      if (!tr || typeof tr !== 'object' || typeof tr.id !== 'string') break;
      const out: QueueTrack = {
        id: tr.id.slice(0, 200), title: str(tr.title, 300), artist: str(tr.artist, 300), album: str(tr.album, 300),
        albumId: str(tr.albumId), artistId: str(tr.artistId), coverArt: str(tr.coverArt), durationSec: finite(tr.durationSec, 0, 1e6),
      };
      tracks.push(dropUndefined(out));
    }
    return { index, offset, total, tracks };
  }
  /** Command arguments: a small plain object or nothing. */
  const cleanArgs = (a: unknown): CleanArgs => {
    if (!a || typeof a !== 'object' || Array.isArray(a)) return null;
    const json = JSON.stringify(a);
    return json.length <= 2048 ? JSON.parse(json) : null;
  };

  // ---- helpers ----
  const send = (ws: WebSocket, msg: unknown) => ws.readyState === 1 && ws.send(JSON.stringify(msg));
  /**
   * Phones on the same network all announce the same Cast receiver. List it once: the copy that
   * plays, else the one announced first. The others stay connected and step in when it leaves.
   */
  const duplicateCasts = (): Set<string> => {
    const shown = new Map<string, string>(); // castId -> device id
    for (const [id, d] of devices) {
      if (!d.castId) continue;
      const cur = shown.get(d.castId);
      if (!cur || (activeOf(id) === id && activeOf(cur) !== cur)) shown.set(d.castId, id);
    }
    return new Set([...devices].filter(([id, d]) => d.castId && shown.get(d.castId) !== id).map(([id]) => id));
  };
  /**
   * The device list. Seen from a player (`viewerRoom`), `active` and `follower` are set only in that player's
   * room: an app that does not know rooms takes the first active device for its own player. The room list
   * names every room's active device; web remotes and the REST API see every room.
   */
  const deviceList = (viewerRoom?: string): Device[] => {
    const hidden = duplicateCasts();
    return [...devices].filter(([id]) => !hidden.has(id)).map(([id, d]) => {
      const room = roomOfDevice.get(id);
      const shown = !viewerRoom || room === viewerRoom;
      return {
        id, name: d.name, kind: d.kind, active: shown && activeOf(id) === id, follower: shown && followers.has(id),
        groupCapable: capable.has(id), castFrom: d.castFrom, fixedVolume: volumeLocked(d) || undefined, server: d.server, room,
        connecting: castRetry?.to === id || undefined,
      };
    });
  };
  /** The room a recipient sees (a player's own), or undefined for a web remote, which sees every room. */
  const viewOf = (id: string) => (devices.get(id)?.kind === 'web' ? undefined : roomOfDevice.get(id));
  /** Can these two devices share a queue? (same music server + account, when both say which) */
  const compatible = (aId: string, bId: string) => !serverCheck || serversMatch(devices.get(aId)?.server, devices.get(bId)?.server);
  const notify = (id: string, msg: unknown) => { const d = devices.get(id); if (d) send(d.ws, msg); };
  const broadcast = (msg: unknown, exceptId?: string) => {
    for (const [id, d] of devices) if (id !== exceptId) send(d.ws, msg);
  };
  /** The queues a recipient gets: a player those of its own room, a web remote all. */
  const queueMap = (viewerRoom?: string): Record<string, QueueWindow> =>
    Object.fromEntries(
      [...devices].flatMap(([id, d]) => (d.queue && (!viewerRoom || roomOfDevice.get(id) === viewerRoom) ? [[id, d.queue]] : [])),
    );
  const announceDevices = () => {
    const rooms = roomList();
    const lists = new Map<string | undefined, Device[]>(); // one list per room seen, built once
    for (const [id, d] of devices) {
      const view = viewOf(id);
      if (!lists.has(view)) lists.set(view, deviceList(view));
      send(d.ws, { t: 'devices', devices: lists.get(view), rooms });
    }
    events.emit('change', 'devices');
  };

  // ---- devices ----
  interface Hello { castFrom?: unknown; castId?: unknown; groupCapable?: boolean; ws: WebSocket; name: unknown; kind: unknown; server: unknown; serverName?: unknown; playHistory?: boolean }
  function join(id: string, { ws, name, kind, server, serverName, playHistory, groupCapable, castFrom, castId }: Hello) {
    if (!devices.has(id) && devices.size >= maxDevices) return { error: 'too many devices' };
    devices.get(id)?.ws.close(4008, 'replaced'); // same device reconnecting
    followers.delete(id);
    // A Cast receiver a phone announces (named after that phone); it plays on its own, never in a group.
    const castSource = kind === 'phone' && typeof castFrom === 'string' ? castFrom.trim().slice(0, 60) || undefined : undefined;
    if (groupCapable && !castSource && kind !== 'web') capable.add(id); else capable.delete(id);
    const entry: DeviceEntry = {
      castFrom: castSource,
      castId: castSource && typeof castId === 'string' && /^[0-9a-f]{32}$/.test(castId) ? castId : undefined,
      ws,
      name: String(name || 'Unknown').slice(0, 40),
      kind: kind === 'phone' || kind === 'tv' || kind === 'web' ? kind : 'desktop',
      server: cleanServerKeys(server),
      serverName: cleanServerName(serverName),
      playHistory,
      state: null, // the latest state THIS device reported (relative REST commands start from it)
      queue: null, // the latest queue window THIS device reported
    };
    devices.set(id, entry);
    regroup();
    const web = entry.kind === 'web';
    // A player's own room; a web remote has none and starts on the default room.
    const room = (web ? defaultRoom() : roomOfDevice.get(id)) ?? null;
    const view = viewOf(id);
    send(ws, {
      t: 'welcome', v: PROTOCOL, you: id, room, rooms: roomList(), devices: deviceList(view),
      state: roomState(room ?? undefined).lastState,
      ...(web ? { states: allStates(), ...(update ? { update } : {}) } : {}),
      settings: sharedSettings, syncConfig, syncCatalog: CATALOG, serverCheck, queues: queueMap(view),
    });
    announceDevices();
    return {};
  }

  /**
   * The user switched music server/account on a device, or renamed the server. `serverName` left out = the
   * server has no name: the apps leave it out exactly then, so a name from the previous server must not stay.
   */
  function setServer(id: string, server: unknown, serverName?: unknown, playHistory?: boolean) {
    const d = devices.get(id);
    if (!d) return;
    d.server = cleanServerKeys(server);
    d.serverName = cleanServerName(serverName);
    d.playHistory = playHistory;
    regroup();
    for (const member of followers) {
      const lead = activeOf(member);
      if (!lead || !compatible(lead, member)) removeFollower(member);
    }
    announceDevices();
  }

  /** Returns true when the device really left (not when an old connection of it closes). */
  function leave(id: string, ws: WebSocket): boolean {
    if (devices.get(id)?.ws !== ws) return false;
    const roomId = roomOfDevice.get(id);
    const r = roomState(roomId);
    followers.delete(id);
    capable.delete(id);
    if (r.activeId === id && followersIn(roomId).length) selectOutput(id, false, id);
    devices.delete(id);
    if (pending?.prevId === id) pending.finish(); // the playing device vanished mid-handoff: nothing left to wait for
    if (starting?.to === id) endStarting();
    if (r.activeId === id) {
      r.activeId = null;
      // Like Spotify: when the active device disappears, playback stops. Keep the
      // last position so another device can pick up from there.
      if (roomId && r.lastState?.from === id) {
        const pos = (r.lastState.positionSec ?? 0) + (r.lastState.playing ? (Date.now() - r.lastState.ts) / 1000 : 0);
        r.lastState = { ...r.lastState, positionSec: pos, playing: false, ts: Date.now() };
        sendRoomState(roomId);
      }
    }
    regroup();
    announceDevices();
    return true;
  }

  // ---- playback state ----
  function reportState(id: string, rawState: unknown) {
    if (followers.has(id)) return;
    const state = cleanState(rawState);
    const roomId = roomOfDevice.get(id);
    if (!state || !roomId) return;
    const r = roomState(roomId);
    const playing = !!state.playing;
    const dev = devices.get(id);
    if (dev) dev.state = { ...state, ts: Date.now() };
    // The receiver plays, or a newer Play in its room ends its switch: it no longer connects.
    if (playing && castRetry && roomOfDevice.get(castRetry.to) === roomId) endCastRetry();
    if (playing && starting?.to === id) {
      const { overruled } = starting;
      endStarting();
      // A newer Play on another device of the room overruled this switch while the target loaded: its start is stale.
      if (overruled) {
        command(id, 'pause', null, 'hub');
        return;
      }
    }
    const started = playing && !(r.activeId === id && r.lastState?.from === id && r.lastState.playing);
    // Only one device plays at a time in a room (one music server + account): a device that starts playing
    // becomes the room's active one and the previously active device there is told to pause.
    const paused = playing && r.activeId && r.activeId !== id ? r.activeId : null;
    if (paused) {
      clearFollowers(roomId);
      const old = devices.get(paused);
      if (old) send(old.ws, { t: 'command', from: 'hub', action: 'pause', args: null });
    }
    if (playing) r.activeId = id;
    if (started) lastStartedRoom = roomId;
    // Idle devices must not overwrite the "now playing" state of the active one.
    if (playing || id === r.activeId || !r.activeId) {
      r.lastState = { ...state, from: id, ts: Date.now() };
      // Only the playing device moving on drops the cover. An idle device that fills in while nothing
      // plays (the phone lost its connection for a moment) must not: the phone comes back on the same
      // track and does not upload it again.
      if (r.cover && r.cover.trackId !== r.lastState.trackId && (playing || id === r.activeId)) r.cover = null;
      sendRoomState(roomId, id);
    }
    announceDevices();
    if (playing) supersedeTransfer(id, paused);
    events.emit('change', 'state');
  }

  /**
   * Play was pressed on a third device of the same room while a switch there is still under way: the newest
   * Play wins. While the switch waits for the old device to yield, it is cancelled, so the target does not
   * start on top of it, and the old device stays paused. When the target already has the queue and still
   * loads, it is told to pause, and its own start that follows is stale (see reportState). Runs after the new
   * device is announced as active, so the requester can name it.
   */
  function supersedeTransfer(id: string, paused: string | null) {
    if (pending && id !== pending.to && id !== pending.prevId) {
      if (roomOfDevice.get(id) === roomOfDevice.get(pending.to)) pending.abort('started_elsewhere', false);
      return;
    }
    if (!starting || starting.overruled || id === starting.to) return;
    if (roomOfDevice.get(id) !== roomOfDevice.get(starting.to)) return;
    starting.overruled = true;
    if (paused !== starting.to) command(starting.to, 'pause', null, 'hub');
    notify(starting.by, { t: 'transfer-failed', to: starting.to, reason: 'started_elsewhere' });
  }

  /** A player's queue changed: keep it and pass it on to its room and the web remotes (they show any room). */
  function reportQueue(id: string, raw: unknown) {
    const d = devices.get(id);
    const queue = cleanQueue(raw);
    const roomId = roomOfDevice.get(id);
    if (!d || !queue || !roomId) return false;
    d.queue = queue;
    broadcastRoom(roomId, { t: 'queue', from: id, queue }, id);
    events.emit('change', 'queue');
    return true;
  }
  /** The active device of a room (the default room when none is named). */
  const activeDeviceId = (roomId = defaultRoom()) => {
    const a = roomId ? roomStates.get(roomId)?.activeId : null;
    return a && devices.has(a) ? a : null;
  };
  /** A connected player, for requests any player can answer: the room's active one first, then one of the room. */
  const roomPlayer = (roomId = defaultRoom()) =>
    activeDeviceId(roomId) ?? rooms.find((r) => r.id === roomId)?.members.find((m) => devices.has(m));
  const anyPlayer = (roomId = defaultRoom()) =>
    roomPlayer(roomId) ??
    [...devices].find(([, d]) => d.kind !== 'web')?.[0] ??
    null;
  /** The music server + account hashes a device reported (empty = unknown). */
  const serverKeys = (id: string): string[] => devices.get(id)?.server ?? [];
  const isPlayer = (id: string) => (devices.get(id)?.kind ?? 'web') !== 'web';

  /**
   * Phones and TVs set their volume with their own buttons. A volume command from elsewhere changes the
   * app's player volume, which those buttons cannot raise again, so the hub does not pass it on.
   * A Cast receiver is the exception: there the command sets the receiver's own volume.
   */
  const volumeLocked = (d: DeviceEntry) => (d.kind === 'phone' || d.kind === 'tv') && !d.castFrom;

  function removeFollower(id: string) {
    followers.delete(id);
    notify(id, { t: 'group-stop' });
  }

  function castEnded(id: string) {
    const roomId = roomOfDevice.get(id);
    const r = roomState(roomId);
    if (!devices.get(id)?.castFrom || !roomId || r.activeId !== id) return;
    if (r.lastState?.from === id) {
      r.lastState = { ...r.lastState, playing: false, ts: Date.now() };
      sendRoomState(roomId);
    }
    r.activeId = null;
    clearFollowers(roomId);
    announceDevices();
  }

  /** The players that play along in a room. */
  const followersIn = (roomId: string | undefined) => [...followers].filter((f) => roomOfDevice.get(f) === roomId);
  function clearFollowers(roomId: string | undefined) {
    for (const id of followersIn(roomId)) removeFollower(id);
  }

  function selectOutput(id: string, enabled: boolean, by: string) {
    if (!isPlayer(id) || pending) return;
    const roomId = roomOfDevice.get(id);
    const r = roomState(roomId);
    if (!r.activeId && enabled) return void transfer(id, by);
    if (!roomId || !r.activeId) return;
    if (id === r.activeId && !enabled) {
      const next = followersIn(roomId)[0];
      if (next) {
        followers.delete(next);
        notify(next, { t: 'group-promote' });
        r.activeId = next;
        if (r.lastState) r.lastState = { ...r.lastState, from: next };
      } else {
        r.activeId = null;
        if (r.lastState) r.lastState = { ...r.lastState, playing: false, ts: Date.now() };
      }
      command(id, 'pause', null, by);
    } else if (enabled && id !== r.activeId && capable.has(id) && capable.has(r.activeId) && compatible(r.activeId, id)) {
      // Only a group-capable player leads a group: a Cast receiver or TV app plays on its own.
      followers.add(id);
    } else if (!enabled && followers.has(id)) {
      removeFollower(id);
    }
    announceDevices();
    if (r.lastState) {
      const now = Date.now();
      const elapsed = r.lastState.playing ? (now - r.lastState.ts) / 1000 : 0;
      r.lastState = { ...r.lastState, ts: now, positionSec: (r.lastState.positionSec ?? 0) + elapsed };
      sendRoomState(roomId, r.activeId ?? undefined);
    }
  }

  function command(toId: string, action: unknown, args: unknown, fromId: string) {
    const lead = activeOf(toId);
    const target = followers.has(toId) && lead ? lead : toId;
    const t = devices.get(target);
    if (!t || typeof action !== 'string' || action.length > 40) return false;
    if (action === 'volume' && volumeLocked(t)) return false;
    send(t.ws, { t: 'command', from: fromId, action, args: cleanArgs(args) });
    return true;
  }

  /**
   * Move playback to `toId`.
   *
   * - Playback moves within the target's room (one music server + account): the room's active device
   *   hands over. If that room has none, the device that started playing last in another room does
   *   (not for click-to-play), which only works when both use the same music server.
   * - Both ends must use the same music server + account, because the queue travels through that
   *   server (refused with `server_mismatch` otherwise).
   * - If another device is playing it is asked to pause and SAVE its queue position ("yield"), and
   *   the target only starts once that save is confirmed. If the save fails (`yielded ok: false`),
   *   the transfer is cancelled (and the old device resumes) instead of letting the target load an
   *   outdated queue. If nothing answers within the timeout, the old device is told to pause and the
   *   target starts from the last state the hub knows.
   * Returns { ok: true } or { error }.
   */
  function transfer(toId: string, byId: string, fresh = false): { ok?: true; error?: string } {
    const target = devices.get(toId);
    if (!target || target.kind === 'web') return { error: 'device_cannot_play' }; // web remotes can't play audio
    const roomId = roomOfDevice.get(toId);
    const here = activeDeviceId(roomId ?? null);
    // Who plays now and hands over, and whose queue is being moved: the requester's own (click-to-play) or the playing device's.
    const playingId = here ?? (fresh ? null : playingElsewhere(roomId));
    const sourceId = fresh ? byId : playingId;
    if (sourceId && sourceId !== toId && devices.has(sourceId) && !compatible(sourceId, toId)) {
      return { error: 'server_mismatch' };
    }
    if (!fresh && !pending && here === toId) {
      clearFollowers(roomId);
      announceDevices();
      return { ok: true };
    }
    clearFollowers(roomId);
    if (pending) clearTimeout(pending.timer);
    endStarting(); // a new switch replaces one whose target still loads
    endCastRetry();
    const prevId = playingId && playingId !== toId ? playingId : null;
    // The playback that moves: the old device's room, else the target's own.
    const moving = () => (prevId ? roomStateOf(prevId) : roomStateOf(toId)).lastState;
    const before = moving();
    const wasPlaying = !!(prevId && before?.from === prevId && before.playing);

    const abort = (reason: string, resume = true) => {
      const p = pending;
      if (p?.to !== toId) return;
      clearTimeout(p.timer);
      pending = null;
      if (resume && wasPlaying && prevId) command(prevId, 'play', null, 'hub'); // carry on where it was
      notify(byId, { t: 'transfer-failed', to: toId, reason });
    };
    const finish = () => {
      const p = pending;
      if (p?.to !== toId) return;
      clearTimeout(p.timer);
      pending = null;
      const t = devices.get(toId);
      if (!t) return;
      const state = moving();
      roomStateOf(toId).activeId = t.castFrom ? null : toId;
      if (!t.castFrom) lastStartedRoom = roomOfDevice.get(toId) ?? lastStartedRoom;
      lastTakeover = { to: toId, by: byId };
      endStarting();
      // Until the target reports playing (or the window ends), a newer Play elsewhere overrules it.
      const timer = setTimeout(() => { if (starting?.to === toId) starting = null; }, yieldTimeoutMs);
      timer.unref(); // only a window, nothing to wait for on shutdown
      starting = { to: toId, by: byId, overruled: false, timer };
      const takeover = () => ({
        t: 'takeover', from: byId, state, fresh,
        ageMs: state ? Date.now() - state.ts : 0,
        server: (sourceId && devices.get(sourceId)?.server) ?? [], // lets the target double-check
      });
      send(t.ws, takeover());
      if (t.castFrom) retryCast(toId, () => send(devices.get(toId)!.ws, takeover()));
      announceDevices();
    };
    // No answer in time (an app that does not know `yield`, or one that hangs): the user asked for the
    // switch, so stop the old device and start the target from the last state the hub knows.
    const timedOut = () => {
      if (pending?.to !== toId) return;
      if (prevId) command(prevId, 'pause', null, 'hub');
      finish();
    };
    pending = { to: toId, prevId, timer: setTimeout(timedOut, yieldTimeoutMs), finish, abort };
    if (!prevId) finish();
    else send(devices.get(prevId)!.ws, { t: 'yield', to: toId, from: byId });
    return { ok: true };
  }

  /** The device that plays in another room than `roomId` (the room that started last first), for a switch into an idle room. */
  function playingElsewhere(roomId: string | undefined): string | null {
    const others = [lastStartedRoom, ...rooms.map((r) => r.id)].filter((id): id is string => !!id && id !== roomId);
    for (const id of others) {
      const s = roomStates.get(id);
      if (s?.activeId && devices.has(s.activeId) && s.lastState?.playing) return s.activeId;
    }
    return lastStartedRoom && lastStartedRoom !== roomId ? activeDeviceId(lastStartedRoom) : null;
  }

  /** The playing device answered the yield: `ok: false` means its queue could NOT be saved. */
  const yielded = (id: string, ok = true, reason?: string) => {
    if (!pending || pending.prevId !== id) return;
    if (ok) pending.finish();
    else pending.abort(typeof reason === 'string' ? reason : 'queue_save_failed');
  };

  /**
   * A Cast receiver that has not reported playing within castRetryMs gets the same takeover once more. Not when its
   * switch is over: a newer switch or Play (also on the casting phone), the receiver said it failed, or it left.
   * Without playing within castRetryMs of the second takeover it no longer counts as connecting.
   */
  function retryCast(id: string, again: () => void) {
    endCastRetry();
    const later = (run: () => void) => {
      const timer = setTimeout(run, castRetryMs);
      timer.unref(); // nothing to wait for on shutdown
      return timer;
    };
    const giveUp = () => {
      castRetry = null;
      announceDevices();
    };
    castRetry = {
      to: id,
      timer: later(() => {
        const over = !devices.has(id) || lastTakeover?.to !== id || !!roomStateOf(id).activeId;
        if (over || (starting?.to === id && starting.overruled)) return giveUp();
        again();
        castRetry = { to: id, timer: later(giveUp) };
      }),
    };
  }

  /** The target could not load the queue it was handed: nobody plays, tell whoever asked. */

  function takeoverFailed(id: string, reason: unknown) {
    const last = lastTakeover;
    if (last?.to !== id) return;
    const { by } = last;
    lastTakeover = null;
    if (starting?.to === id) endStarting();
    if (castRetry?.to === id) endCastRetry();
    const r = roomStateOf(id);
    if (r.activeId === id) r.activeId = null;
    announceDevices();
    notify(by, { t: 'transfer-failed', to: id, reason: typeof reason === 'string' ? reason.slice(0, 40) : 'takeover_failed' });
  }

  /** Relay to devices that can share a queue with `fromId` (so a queue change never reaches a foreign account). */
  function relayToCompatible(fromId: string, msg: unknown) {
    for (const [id, d] of devices) if (id !== fromId && compatible(fromId, id)) send(d.ws, msg);
  }

  // ---- shared settings ----
  function updateSettings({ category, value, init }: Json, ws: WebSocket): string | undefined {
    if (!isCategory(category) || !syncConfig[category]) return;
    const cat = category;
    const clean = cleanValue(value);
    if (!clean) return;
    // init = "I am only offering my values to an empty slot". If someone filled it already,
    // keep that value and tell this device to adopt it (avoids two devices racing to define it).
    if (init === true && sharedSettings[cat]) {
      send(ws, { t: 'settings', category: cat, value: sharedSettings[cat] });
      return;
    }
    sharedSettings[cat] = clean;
    saveSettings();
    return cat;
  }

  function setSyncConfig(category: unknown, enabled: unknown) {
    if (!isCategory(category)) return false;
    const cat = category;
    syncConfig[cat] = enabled === true;
    if (!syncConfig[cat]) delete sharedSettings[cat]; // re-enabling starts fresh instead of reviving stale values
    saveSettings();
    broadcast({ t: 'sync-config', config: syncConfig });
    return true;
  }

  // ---- cover art (uploaded by the active device; the hub never talks to Navidrome) ----
  function setCover(id: string, msg: unknown) {
    if (!msg || typeof msg !== 'object') return false;
    const { trackId, mime, data } = msg as Json;
    if (typeof trackId !== 'string' || typeof mime !== 'string' || typeof data !== 'string') return false;
    const r = roomStateOf(id);
    if (!r.lastState || r.lastState.from !== id || trackId !== r.lastState.trackId) return false;
    const check = COVER_TYPES.get(mime);
    if (!check || data.length > COVER_MAX_BYTES * 1.4) return false;
    const buf = Buffer.from(data, 'base64');
    if (buf.length < 16 || buf.length > COVER_MAX_BYTES || !check(buf)) return false;
    r.cover = { trackId, mime, buf, etag: crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16) };
    events.emit('change', 'cover');
    return true;
  }
  /** The room that plays `trackId` (the default room's state when no track is named). */
  const roomOfTrack = (trackId: string): string | null =>
    !trackId ? defaultRoom() : (rooms.find((r) => roomStates.get(r.id)?.lastState?.trackId === trackId)?.id ?? null);
  const getCover = (trackId: string) => {
    const cover = roomState(roomOfTrack(trackId) ?? undefined).cover;
    return cover && (!trackId || trackId === cover.trackId) ? cover : null;
  };
  /** The current track of the room that plays `trackId` (or of the default room), for fetching the cover when none was uploaded. */
  const nowPlaying = (trackId = '') => {
    const room = roomOfTrack(trackId);
    const s = room ? roomStates.get(room)?.lastState : null;
    return room && s?.trackId ? { trackId: s.trackId, coverArt: s.coverArt, room } : null;
  };

  // ---- REST-facing helpers ----
  /** Where a device's playback is right now, from the state it last reported. */
  function positionOf(st: (PlayerState & { ts: number }) | null | undefined): number | null {
    if (!st) return null;
    let pos = (st.positionSec ?? 0) + (st.playing ? (Date.now() - st.ts) / 1000 : 0);
    if (st.durationSec && st.durationSec > 0) pos = Math.min(pos, st.durationSec);
    return Math.max(0, pos);
  }

  function restTrack(s: PlayerState | null, publicUrl: string, cover?: RoomState['cover']) {
    return s?.trackId
      ? {
          id: s.trackId,
          title: s.title ?? null,
          artist: s.artist ?? null,
          album: s.album ?? null,
          album_id: s.albumId ?? null,
          artist_id: s.artistId ?? null,
          duration_sec: s.durationSec ?? null,
          cover_url: cover && cover.trackId === s.trackId
            ? `${publicUrl}/api/cover?track=${encodeURIComponent(s.trackId)}&v=${cover.etag}`
            : s.coverArt
              ? `${publicUrl}/api/cover?track=${encodeURIComponent(s.trackId)}&v=a-${encodeURIComponent(s.coverArt)}`
              : null,
        }
      : null;
  }

  function apiDevices(publicUrl = '', includePlayback = false) {
    return deviceList().filter((d) => d.kind !== 'web').map(({ server: _server, ...d }) => {
      if (!includePlayback) return d;
      const device = devices.get(d.id);
      const state = d.follower ? roomStateOf(d.id).lastState : device?.state ?? null;
      return {
        ...d,
        cast_id: device?.castId,
        playback: state && {
          playing: !!state.playing,
          track: restTrack(state, publicUrl, roomStateOf(d.id).cover),
          position_sec: positionOf(state),
          volume: state.volume ?? null,
        },
      };
    });
  }

  function apiQueue(room = defaultRoom()) {
    const active = activeDeviceId(room);
    return { room, device: active, queue: active ? devices.get(active)?.queue ?? null : null };
  }

  /** The REST state of a room (the default room when none is named). */
  function snapshot(publicUrl = '', roomId = defaultRoom()) {
    const { lastState: s, cover } = roomState(roomId ?? undefined);
    const activeId = activeDeviceId(roomId);
    const act = activeId && devices.get(activeId);
    const pos = positionOf(s);
    return {
      server_time: new Date().toISOString(),
      room: roomId,
      rooms: roomList(),
      active_device: act ? { id: activeId, name: act.name, kind: act.kind } : null,
      playing: !!(act && s?.playing),
      track: restTrack(s, publicUrl, cover),
      position_sec: pos === null ? null : Math.round(pos * 10) / 10,
      volume: s?.volume ?? null,
      shuffle: s?.shuffle ?? null,
      repeat: s?.repeat ?? null,
      devices: apiDevices(),
    };
  }

  /**
   * A device by id, exact name, or part of a name (case-insensitive), so "laptop" finds
   * "Psysonic laptop". Partial matches only consider players and must be unambiguous.
   * Returns { id } or { error: 'unknown_device' | 'ambiguous_device', matches? }.
   */
  type Resolved = { id: string; error?: undefined; matches?: undefined } | { id?: undefined; error: string; matches?: string[] };
  function resolveDevice(ref: unknown): Resolved {
    const q = typeof ref === 'string' ? ref.trim().toLowerCase() : '';
    if (!q) return { error: 'unknown_device' };
    if (devices.has(ref as string)) return { id: ref as string };
    const hidden = duplicateCasts(); // a name finds the Cast receiver that is listed, not a hidden copy
    const listed = [...devices].filter(([id]) => !hidden.has(id));
    for (const [id, d] of listed) if (d.name.toLowerCase() === q) return { id };
    const players = listed.filter(([, d]) => d.kind !== 'web');
    const contains = players.filter(([, d]) => d.name.toLowerCase().includes(q));
    if (contains.length === 1) return { id: contains[0][0] };
    if (contains.length > 1) {
      const starts = contains.filter(([, d]) => d.name.toLowerCase().startsWith(q));
      if (starts.length === 1) return { id: starts[0][0] };
      return { error: 'ambiguous_device', matches: contains.map(([, d]) => d.name) };
    }
    return { error: 'unknown_device' };
  }
  const deviceError = (r: Resolved): ApiResult => ({
    status: r.error === 'ambiguous_device' ? 409 : 404,
    error: r.error,
    ...(r.matches ? { matches: r.matches } : {}),
  });

  /**
   * Validate + normalize a REST command and send it to the target device.
   * Relative values (delta) are turned into absolute ones here, from the last reported state.
   */
  function apiCommand(action: string, args: unknown, deviceRef?: string): ApiResult {
    if (!ACTIONS.has(action)) return { status: 400, error: 'unknown_action' };
    let toId = activeDeviceId();
    if (deviceRef) {
      const r = resolveDevice(deviceRef);
      if (r.error !== undefined) return deviceError(r);
      toId = r.id;
    }
    if (!toId || !devices.has(toId)) return { status: 409, error: 'no_active_device' };
    const target = devices.get(toId)!;
    if (target.kind === 'web') return { status: 400, error: 'device_cannot_play' };
    if (action === 'volume' && volumeLocked(target)) return { status: 409, error: 'volume_on_device' };
    const a = (args && typeof args === 'object' ? args : {}) as Json;
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    // Relative values (delta, toggle, cycle) start from what THIS device last reported, not from
    // whichever device happens to be the active one.
    const ref = target.state;
    const unknown = (field: string): ApiResult => ({ status: 409, error: 'device_state_unknown', field });
    let out: Json | null = null;

    if (action === 'playItem') {
      const { kind, id, index } = a;
      const mode = a.mode ?? 'play';
      if (kind !== 'song' && kind !== 'album' && kind !== 'playlist') {
        return { status: 400, error: 'invalid_item_kind' };
      }
      if (typeof id !== 'string' || id.length > 512 || !id.trim()) {
        return { status: 400, error: 'invalid_item_id' };
      }
      if (mode !== 'play' && mode !== 'next' && mode !== 'add') {
        return { status: 400, error: 'invalid_item_mode' };
      }
      if (index !== undefined && (mode !== 'play' || !Number.isSafeInteger(index) || (index as number) < 0)) {
        return { status: 400, error: 'invalid_item_index' };
      }
      out = index === undefined ? { kind, id, mode } : { kind, id, mode, index };
    } else if (action === 'seek') {
      const abs = num(a.positionSec ?? a.position);
      const delta = num(a.delta);
      if (abs === null && delta === null) return { status: 400, error: 'seek_needs_position_or_delta' };
      const base = positionOf(ref);
      if (abs === null && base === null) return unknown('position');
      const dur = ref?.durationSec && ref.durationSec > 0 ? ref.durationSec : Infinity;
      out = { positionSec: Math.min(dur, Math.max(0, abs ?? base! + delta!)) };
    } else if (action === 'volume') {
      const abs = num(a.volume);
      const delta = num(a.delta);
      if (abs === null && delta === null) return { status: 400, error: 'volume_needs_volume_or_delta' };
      if (abs === null && typeof ref?.volume !== 'number') return unknown('volume');
      out = { volume: Math.min(1, Math.max(0, abs ?? ref!.volume! + delta!)) };
    } else if (action === 'shuffle') {
      if (a.value === 'toggle') {
        if (typeof ref?.shuffle !== 'boolean') return unknown('shuffle');
        out = { value: !ref!.shuffle };
      } else if (typeof a.value === 'boolean') {
        out = { value: a.value };
      } else {
        return { status: 400, error: 'shuffle_needs_boolean_or_toggle' };
      }
    } else if (action === 'repeat') {
      const order: unknown[] = ['off', 'all', 'one'];
      if (a.value === 'cycle') {
        if (!order.includes(ref?.repeat)) return unknown('repeat');
        out = { value: order[(order.indexOf(ref!.repeat) + 1) % 3] };
      } else if (order.includes(a.value)) {
        out = { value: a.value };
      } else {
        return { status: 400, error: 'repeat_needs_off_all_one_or_cycle' };
      }
    }
    command(toId, action, out, 'api');
    return { status: 200, ok: true, target: { id: toId, name: target.name } };
  }

  function apiTransfer(deviceRef: string | undefined): ApiResult {
    const r = resolveDevice(deviceRef);
    if (r.error !== undefined) return deviceError(r);
    const toId = r.id;
    const out = transfer(toId, 'api', false);
    if (out.error) return { status: out.error === 'server_mismatch' ? 409 : 400, error: out.error };
    // The handoff itself is asynchronous (the playing device saves its queue first): check /api/state afterwards.
    return { status: 200, ok: true, target: { id: toId, name: devices.get(toId)?.name } };
  }

  // ---- update notice (docs/PROTOCOL.md, "Update notice"): found by updateCheck.ts, shown by web remotes ----
  let update: UpdateInfo | null = null;
  function setUpdate(info: UpdateInfo) {
    update = info;
    for (const d of devices.values()) if (d.kind === 'web') send(d.ws, { t: 'update', ...info });
  }

  return {
    events, CATALOG, deviceList, isConnected: (id: string) => devices.has(id),
    hasPlayHistory: () => [...devices.values()].some((d) => d.playHistory), broadcast, send, setUpdate,
    castEnded, selectOutput, join, leave, setServer, reportState, reportQueue, activeDeviceId, anyPlayer, roomPlayer, isPlayer, serverKeys, notify, command, transfer, yielded, takeoverFailed, relayToCompatible,
    updateSettings, setSyncConfig, setCover, getCover, nowPlaying,
    snapshot, apiDevices, apiQueue, apiCommand, apiTransfer, resolveDevice, roomList, roomExists,
    relaySettings: (cat: string, value: unknown, fromId: string) => broadcast({ t: 'settings', category: cat, value }, fromId),
    get sharedSettings() { return sharedSettings; },
    get syncConfig() { return syncConfig; },
  };
}
