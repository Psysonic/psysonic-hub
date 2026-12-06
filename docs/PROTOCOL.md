# Wire protocol (version 1)

What the Psysonic apps speak: JSON messages over a WebSocket at `/ws`.

## Handshake

The first message must be `hello` within 5 seconds:

`{ "t": "hello", "v": 1, "token": "...", "deviceId": "desk-1a2b", "name": "Psysonic Desktop", "kind": "desktop" }`

- `kind` is `desktop`, `phone`, `tv` or `web`. A `web` device is a remote: it can control players but is not one itself.
- The web page authenticates with its login session cookie instead of a token and is always treated as `web`.
- `deviceId`: 4 to 64 characters of letters, digits, `_` and `-`.
- Google Cast receivers: a phone announces each receiver it can cast to as a device of its own (its own connection and `deviceId`, `kind: "phone"`), with `castFrom` (the phone's name, up to 60 characters) and `castId`. Such a device is never group-capable and becomes the active one only once it reports playing. When the phone stops casting it sends `cast-ended`.
- `castId`: the first 32 hex digits (lowercase) of the SHA-256 of the receiver's Cast device ID (`CastDevice.getDeviceId()` on Android, the ID Google Cast itself uses to tell whether two receivers are the same device). Every phone sends the same value for the same receiver; it does not change with the receiver's address or name, and the hub never sees the ID itself. The hub lists a receiver once even when several phones announce it: the copy that plays, else the one announced first; the others step in when it leaves. Test value: device ID `0123456789abcdef0123456789abcdef` → `3eb1bd439947eb762998e566ccc2e099`. Other values are ignored.
- `server` (optional): up to 4 server keys that identify the music server + account this device uses, one for the main and one for the alternate address (see [Server keys](#server-keys)). The hub never sees the address, only compares keys. Devices without it count as compatible.

The hub answers with `welcome`: `{ t, v, you, devices, state, settings, syncConfig, syncCatalog, serverCheck, queues }`. `queues` maps device ids to the latest queue window each player reported. Each entry of `devices` is `{ id, name, kind, active, server }`, plus `follower`, `groupCapable`, `castFrom` and `fixedVolume` when they apply. `fixedVolume: true` (phones and TVs, not Cast receivers): the device sets its volume with its own buttons; the hub drops `volume` commands to it, so remotes should not offer a volume slider for it.

## Device messages (players)

| Message | Meaning |
|---|---|
| `state` `{ state: { trackId, title, artist, album, albumId, artistId, coverArt, durationSec, positionSec, playing, volume, shuffle, repeat } }` | Playback state. Sent on changes plus a slow heartbeat. Idle devices do not overwrite the active device's state. |
| `cover` `{ trackId, mime, data }` | The current cover (`image/jpeg|png|webp`, base64, up to 1 MB). Only accepted from the device that reported that track. |
| `queue` `{ queue: { index, offset, total, tracks } }` | A window of this device's queue. `tracks` (up to 300, each `{ id, title, artist, album, albumId, artistId, coverArt, durationSec }`) start at absolute position `offset`; `index` is the current track's absolute position, `total` the queue length. Sent on connect and when the queue or the current track changes. Relayed to the others as `queue` `{ from, queue }`. |
| `browse-result` `{ rid, result }` or `{ rid, error }` | Answer to `browse`. `result` holds an optional `item` (the album, artist or playlist itself) and lists `albums`, `artists`, `songs`, `playlists`, plus `more: true` when another page exists. Only accepted from the device that was asked, once. |
| `art` `{ rid, mime, data }` | Answer to `art-request`: the image (`image/jpeg|png|webp`, base64, up to 256 KB), or no `data` when there is none. |
| `yielded` `{ to, ok, reason? }` | Answer to `yield`. `ok: true` = "I paused and my queue is saved". `ok: false` = the save failed (`reason`, e.g. `queue_save_failed`, `queue_sync_disabled`); the transfer is cancelled. Omitting `ok` counts as true (older apps). |
| `takeover-failed` `{ reason }` | The device was handed playback but could not load the queue. |
| `server` `{ server }` | The user switched music server or account on this device. |
| `queue-changed` | The shared queue changed (already saved to the music server). Relayed to the others. |
| `settings` `{ category, value, init? }` | A settings category changed. `init: true` only fills an empty slot. |
| `cast-ended` | A Cast receiver device: the phone stopped casting. If it was playing, playback is marked stopped and no device is active. |
| `ping` | Answered with `pong`. |

## Messages any device can send

| Message | Meaning |
|---|---|
| `command` `{ to, action, args }` | Control another device. Actions: `play`, `pause`, `toggle`, `next`, `prev`, `seek` (`{positionSec}`), `volume` (`{volume}`; dropped for devices with `fixedVolume`), `shuffle` (`{value}`), `repeat` (`{value}`), and `shuffleQueue` / `shuffleUpcomingQueue` (reorder the queue on that device; sent by the apps, not offered by the REST API). There is no undo message: while another device plays, undo/redo restore the queue locally and the change reaches the playing device through the shared queue. While a slider is dragged, send at most about 10 volume commands per second (the hub cuts off connections that exceed its message budget). |
| `transfer` `{ to, fresh? }` | Move playback to a device. Refused with `transfer-failed` / `server_mismatch` when the two devices use different music servers or accounts. Otherwise the current player is asked to `yield` first, and the target only starts after it confirms `ok: true`, or after `HUB_YIELD_TIMEOUT_MS` without an answer (see Handoff). `fresh: true` starts the loaded queue from the beginning (here the requester's own queue is the one being moved). |
| `sync-config` `{ category, enabled }` | Switch a settings category on or off for all devices. |
| `browse` `{ to, rid, req }` | Look something up in the library of player `to` (when `to` is not a player: the active one, else any). `rid`: 1 to 40 letters, digits, `_`, `-`. `req.kind` is `albums` (`sort`: `newest`, `recent`, `frequent`, `random`, `alphabeticalByName`, `alphabeticalByArtist`, `starred`; `offset`), `artists` (`offset`), `playlists`, `search` (`query`), `album`, `artist` or `playlist` (`id`). The answer arrives as `browse-result`; the hub answers `{ rid, error }` itself for `bad_request`, `no_player`, `busy` (20 open requests per device), `timeout` (15 s) and `player_left`. |

Queue and library commands (players that support them; others ignore them):

| Action | Args | Meaning |
|---|---|---|
| `playIndex` | `{ index, trackId }` | Play that absolute queue position. Ignored when the track there is no longer `trackId`. |
| `moveQueue` | `{ from, to, trackId }` | Move the track at absolute position `from` so it ends up at `to` (taken out, then put back), keeping the current track playing. Ignored when the track at `from` is no longer `trackId` or `to` is outside the queue. The player then reports its new `queue`. |
| `playItem` | `{ kind, id, mode, index? }` | `kind`: `album`, `playlist` or `song`. `mode`: `play` (replace the queue, starting at `index`), `next` (play after the current track) or `add` (append). |

## Messages from the hub

`devices`, `state`, `queue` `{ from, queue }`, `browse` `{ rid, from, req }` (to players), `browse-result` (to the requester), `art-request` `{ rid, coverArt, size }` (to a player, for `GET /api/art`), `command` (`from` is a device id or `api`/`hub`), `yield` `{ to }`, `takeover` `{ from, state, ageMs, fresh, server }`, `queue-changed` (only sent to devices on the same music server + account), `settings` `{ category, value }`, `sync-config` `{ config }`, `transfer-failed` `{ to, reason }`, `pong`.

`transfer-failed` reasons: `server_mismatch`, `device_cannot_play`, `queue_save_failed`, `queue_sync_disabled`, `queue_unavailable`, `started_elsewhere`. When a handoff is cancelled after the playing device already paused, the hub tells it to play again (not with `started_elsewhere`: then another device plays).

## Handoff

1. Check compatibility (same music server + account).
2. Ask the playing device to `yield`: it pauses and saves its queue and position to the music server.
3. When it answers `ok: true`, send `takeover` to the target, which loads that queue and resumes.

A failed save (`ok: false`) cancels the transfer instead of letting the target load an outdated queue: the playing device is told to `play` again and the requester gets `transfer-failed`.

No answer within `HUB_YIELD_TIMEOUT_MS` (default 10 s) is not a failure: the hub sends the playing device `command` `pause` (`from: "hub"`) and the target `takeover` with the last state the hub has, so the switch still happens. The target then loads the queue last saved on the music server, which can be older. A `yielded` that arrives later is ignored. Every player must therefore follow a `pause` command from the hub, and should answer `yield` so its current queue is saved. Fixed test case: `test/handoff.test.ts`, "a playing device that never answers the yield".

If the playing device disconnects mid-handoff there is nothing left to wait for and the takeover proceeds.

Play pressed on the device itself works like this: a device that reports `state` with `playing: true` becomes the active one, and the device that played before gets `command` `pause` (`from: "hub"`). If that happens on a third device while a handoff still waits for `yielded`, the newest Play wins: the handoff is cancelled, the target gets no `takeover`, the old device stays paused, and the requester gets `transfer-failed` with `started_elsewhere`. Fixed test cases: `test/handoff.test.ts`, "Play pressed on a device itself".

## Server keys

A server key tells the hub and the other devices which music server + account a device uses, without revealing either. Every device of one hub must compute it the same way:

```text
secret = normalizedUrl + "\n" + user
salt   = "psysonic-hub-server-key:" + token
key    = hex( PBKDF2-HMAC-SHA256(secret, salt, 100000 iterations, 32 bytes) )
```

- `normalizedUrl`: the server address parsed as a URL, written as `protocol//host` + path, with the host in lower case and trailing slashes removed (`https://Music.Example.com:4533/navidrome/` becomes `https://music.example.com:4533/navidrome`). An address that does not parse is trimmed, lower-cased and stripped of trailing slashes.
- `user`: the user name, trimmed and lower-cased (Subsonic servers match user names without regard to case).
- `token`: the device token exactly as sent in `hello`, trimmed.
- The result is 64 lower-case hex characters. One key per address: the main address and, if set, the alternate address.

The token is the salt because it is **one value per hub, shared by all its devices**. That keeps keys comparable between devices while two hubs never produce the same key, and the slow hash makes guessing the address and user name from a key expensive. Regenerating the token disconnects every device, and they all reconnect with new keys. Per-device tokens would break this scheme: if the hub ever gets them, the salt must stay one value per hub.

Test vector (checked by `test/server-keys.test.ts`):

| Input | Value |
|---|---|
| token | `0123456789abcdef0123456789abcdef0123456789abcdef` |
| server address | `https://Music.Example.com:4533/navidrome/` |
| user name | ` Alice ` (with the spaces) |
| key | `aeb898a40daab0329dcebcc2a3d0fbb27614e59b05750dc805232be20a5ae3d7` |

Older apps sent an unsalted SHA-256 of the same secret. Such keys never match the salted ones, so a device on an old app version and one on a new version count as different servers until both are updated.

## Quick Connect

A TV signs in with a six-digit code instead of the device token. The TV only needs the hub address; someone who is already signed in confirms the code.

1. The TV sends `POST /quick-connect/start` `{ "name": "Living room TV" }` and gets `{ "code": "482913", "secret": "<64 hex>", "expiresIn": 300, "interval": 2 }`. It shows the code as two groups of three, `482 913`, together with its name.
2. The TV sends `POST /quick-connect/poll` `{ "secret": "..." }` every `interval` seconds. Answers: `200 { "status": "pending" }`, `200 { "status": "approved", "token": "<device token>" }` (once; the code is gone afterwards) or `404 { "status": "expired" }` (ask for a new code).
3. On another device: `POST /quick-connect/check` `{ "code": "482 913" }` answers `{ "name": "Living room TV" }`, so the person can see which device they confirm. `POST /quick-connect/approve` `{ "code": "482 913" }` answers `{ "ok": true, "name": "Living room TV" }`. Both need the web login session (from this site, `content-type: application/json`) or `Authorization: Bearer <device token>`, and answer `404 { "error": "invalid_code" }` for a wrong, expired or already confirmed code. Ten wrong codes lock the address out like wrong passwords.
4. The TV connects to `/ws` with the token and `kind: "tv"`.

Codes: `CODE_LENGTH` 6 digits, valid 5 minutes, at most 3 waiting per address and 20 per hub. Regenerating the device token drops every waiting code. All four steps allow any origin (`access-control-allow-origin: *`, never with credentials), so app web views can call them: `start` and `poll` carry no credentials, `check` and `approve` from another origin work only with `Authorization: Bearer <device token>`, because a browser sends no cookie there and the login session stays same-site.

When a code is typed, spaces and dashes are ignored. Fixed test values (`test/quick-connect.test.ts`):

| Typed | Code |
|---|---|
| ` 482-913 ` | `482913` |
| `482 913` | `482913` |
| `48291`, `4829134`, `48a913` | not a code |

`482913` is shown as `482 913`.

## Close codes

4001 hello timeout, 4002 bad JSON, 4003 hello first, 4004 unsupported protocol, 4005 unauthorized (also: the web login this socket belongs to was signed out or expired), 4006 bad deviceId, 4007 too many devices, 4008 replaced by a newer connection of the same device, 4010 too many connections, 4011 this address is locked out after repeated failures, 4012 message rate exceeded (the hub allows about 30 messages per second per connection; a cover image counts as ten).

## Connecting by QR code

The web page's Settings show the hub address and the device token, and, once the token is shown, both as a QR code for apps that can scan one. The code holds

```text
psysonic-hub://connect?v=1&url=<hub address>&token=<device token>
```

with `url` and `token` URL-encoded. An app reads `url` as the hub address (the page's own origin, e.g. `https://hub.example.com` or `http://192.168.1.5:5533`) and `token` as the device token, and ignores codes with another scheme or a `v` it does not know. The custom scheme means a phone's camera app does not open it, so the token does not end up in a browser history. A regenerated token makes old codes useless.
