# Wire protocol (version 1)

What the Psysonic apps speak: JSON messages over a WebSocket at `/ws`.

## Handshake

The first message must be `hello` within 5 seconds:

`{ "t": "hello", "v": 1, "token": "...", "deviceId": "desk-1a2b", "name": "Psysonic Desktop", "kind": "desktop" }`

- `kind` is `desktop`, `phone`, `tv` or `web`. A `web` device is a remote: it can control players but is not one itself.
- The web page authenticates with its login session cookie instead of a token and is always treated as `web`.
- `deviceId`: 4 to 64 characters of letters, digits, `_` and `-`.
- Google Cast receivers: a phone announces each receiver it can cast to as a device of its own (its own connection and `deviceId`, `kind: "phone"`), with `castFrom` (the phone's name, up to 60 characters) and `castId`. Such a device is never group-capable and becomes the active one only once it reports playing. When the phone stops casting it sends `cast-ended`. When a Cast receiver does not report `playing: true` within 8 seconds of its `takeover`, the hub sends it the same `takeover` once more (same queue and position, `ageMs` updated). Not when that switch is over by then: a newer switch or Play in the room (also on the casting phone), `takeover-failed` from the receiver, or the receiver left. The app selects the receiver again on the second `takeover`. From the first `takeover` until the receiver plays, the switch is over, or 8 seconds after the second `takeover`, its entry in `devices` has `connecting: true`: remotes say that it connects through its phone. Reason: right after the phone selects the receiver, Android can lose it for a moment and fall back to the phone, which ends the cast; the receivers measured report playing 2.6 to 4 seconds after `takeover`.
- `castId`: the first 32 hex digits (lowercase) of the SHA-256 of the receiver's Cast device ID (`CastDevice.getDeviceId()` on Android, the ID Google Cast itself uses to tell whether two receivers are the same device). Every phone sends the same value for the same receiver; it does not change with the receiver's address or name, and the hub never sees the ID itself. The hub lists a receiver once even when several phones announce it: the copy that plays, else the one announced first; the others step in when it leaves. Test value: device ID `0123456789abcdef0123456789abcdef` → `3eb1bd439947eb762998e566ccc2e099`. Other values are ignored.
- `server` (optional): up to 4 server keys that identify the music server + account this device uses, one for the main and one for the alternate address (see [Server keys](#server-keys)). The hub never sees the address, only compares keys. Devices without it count as compatible.
- `serverName` (optional): the name the user gave this music server in the app, as it is shown there (up to 40 characters; longer ones are cut, control characters dropped). Never the address or the user name. The hub shows it as the name of the device's [room](#rooms).
- `playHistory` (optional): `true` when this app can read the user's listening history from its music server (Navidrome 0.64 or newer). See [Importing a listening history](#importing-a-listening-history).

The hub answers with `welcome`: `{ t, v, you, room, rooms, devices, state, settings, syncConfig, syncCatalog, serverCheck, queues }`. `room` is the device's own room (for a web remote the [default room](#rooms), `null` while no player is connected), `rooms` the list described under [Rooms](#rooms), and `state` the latest state of the device's room (for a web remote: of the [default room](#rooms)). A web remote also gets `states`, the latest state of every room by room id, and `update` when a newer hub version exists (see [Update notice](#update-notice)). `queues` maps device ids to the latest queue window each player of the device's room reported (for a web remote: every player). Each entry of `devices` is `{ id, name, kind, active, server }`, plus `room` (players), `follower`, `groupCapable`, `castFrom`, `fixedVolume` and `connecting` (a Cast receiver that is starting, see above) when they apply. `active` marks the active device of the device's room, so there is one per room. A player sees `active` and `follower` only on devices of its own room (on the others they are `false`), so an app that does not know rooms never takes another server's device for its player; `rooms[].active` names every room's active device. Web remotes see them for every room. `fixedVolume: true` (phones and TVs, not Cast receivers): the device sets its volume with its own buttons; the hub drops `volume` commands to it, so remotes should not offer a volume slider for it.

## Device messages (players)

| Message | Meaning |
|---|---|
| `state` `{ state: { trackId, title, artist, album, albumId, artistId, coverArt, durationSec, positionSec, playing, volume, shuffle, repeat } }` | Playback state. Sent on changes plus a slow heartbeat. Idle devices do not overwrite the active device's state. A device that reports `playing: true` becomes the active device of its room (see [Rooms](#rooms)). |
| `cover` `{ trackId, mime, data }` | The current cover (`image/jpeg|png|webp`, base64, up to 1 MB). Only accepted from the device that reported that track. |
| `queue` `{ queue: { index, offset, total, tracks } }` | A window of this device's queue. `tracks` (up to 300, each `{ id, title, artist, album, albumId, artistId, coverArt, durationSec }`) start at absolute position `offset`; `index` is the current track's absolute position, `total` the queue length. Sent on connect and when the queue or the current track changes. Relayed as `queue` `{ from, queue }` to the other players of its [room](#rooms) and to web remotes. |
| `browse-result` `{ rid, result }` or `{ rid, error }` | Answer to `browse`. `result` holds an optional `item` (the album, artist or playlist itself) and lists `albums`, `artists`, `songs`, `playlists`, plus `more: true` when another page exists. Only accepted from the device that was asked, once. |
| `art` `{ rid, mime, data }` | Answer to `art-request`: the image (`image/jpeg|png|webp`, base64, up to 256 KB), or no `data` when there is none. |
| `yielded` `{ to, ok, reason? }` | Answer to `yield`. `ok: true` = "I paused and my queue is saved". `ok: false` = the save failed (`reason`, e.g. `queue_save_failed`, `queue_sync_disabled`); the transfer is cancelled. Omitting `ok` counts as true (older apps). |
| `takeover-failed` `{ reason }` | The device was handed playback but could not load the queue. |
| `server` `{ server, serverName?, playHistory? }` | The user switched music server or account on this device, or renamed the server. The device may move to another room. Leave `serverName` out when the server has no name: the hub then drops the name of the previous server. |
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

`devices` `{ devices, rooms }`, `state` `{ state, room }` (players get the states of their own room, web remotes those of every room), `queue` `{ from, queue }`, `browse` `{ rid, from, req }` (to players), `browse-result` (to the requester), `art-request` `{ rid, coverArt, size }` (to a player, for `GET /api/art`), `command` (`from` is a device id or `api`/`hub`), `yield` `{ to }`, `takeover` `{ from, state, ageMs, fresh, server }`, `queue-changed` (only sent to devices on the same music server + account), `settings` `{ category, value }`, `sync-config` `{ config }`, `transfer-failed` `{ to, reason }`, `update` `{ version, current, url }` (to web remotes, see [Update notice](#update-notice)), `pong`.

`transfer-failed` reasons: `server_mismatch`, `device_cannot_play`, `queue_save_failed`, `queue_sync_disabled`, `queue_unavailable`, `started_elsewhere`. When a handoff is cancelled after the playing device already paused, the hub tells it to play again (not with `started_elsewhere`: then another device plays).

## Handoff

1. Check compatibility (same music server + account).
2. Ask the playing device to `yield`: it pauses and saves its queue and position to the music server.
3. When it answers `ok: true`, send `takeover` to the target, which loads that queue and resumes.

A failed save (`ok: false`) cancels the transfer instead of letting the target load an outdated queue: the playing device is told to `play` again and the requester gets `transfer-failed`.

No answer within `HUB_YIELD_TIMEOUT_MS` (default 10 s) is not a failure: the hub sends the playing device `command` `pause` (`from: "hub"`) and the target `takeover` with the last state the hub has, so the switch still happens. The target then loads the queue last saved on the music server, which can be older. A `yielded` that arrives later is ignored. Every player must therefore follow a `pause` command from the hub, and should answer `yield` so its current queue is saved. Fixed test case: `test/handoff.test.ts`, "a playing device that never answers the yield".

If the playing device disconnects mid-handoff there is nothing left to wait for and the takeover proceeds.

Play pressed on the device itself works like this: a device that reports `state` with `playing: true` becomes the active one of its [room](#rooms), and the device that played before in that room gets `command` `pause` (`from: "hub"`). If that happens on a third device of the same room while a handoff there is still under way, the newest Play wins and the requester gets `transfer-failed` with `started_elsewhere`. While the handoff still waits for `yielded`, it is cancelled: the target gets no `takeover`, and the old device stays paused. When the target already got `takeover` and has not reported `playing: true` yet (it loads), it gets `command` `pause`; if it starts anyway within `HUB_YIELD_TIMEOUT_MS`, that start is stale: the hub tells it again to pause and the third device stays active. Fixed test cases: `test/handoff.test.ts`, "Play pressed on a device itself" and "Play on a third device after the target was handed the queue".

## Rooms

A room is one music server + account: every player whose server keys overlap with another's, directly or through further players, is in the same room. The main and the alternate address of a server therefore end up in one room as soon as one device knows both. Each room plays on its own: it has its own active device and its own state, and Play on one server never pauses another.

- **Room id**: `r-` followed by the first 12 hex characters of the smallest server key in the room (compared as text). Players that send no server keys share the room `r-none`. With the hub's server check switched off (`HUB_SERVER_CHECK=off`) all players form one room. Treat the id as opaque: it can change when a device with a further address joins or leaves; the latest `devices` message is always right.
- **`rooms`** (in `welcome` and `devices`): `[{ id, name?, n?, active }]`, one entry per room with at least one listed player, ordered by the room's earliest connected player. `active` is the id of the room's active device or `null`.
- **`name`**: the `serverName` of the room's earliest connected player that sent one. Missing when none did. Apps show it exactly as given; without one they show their own word for "Music server". The hub never sends the address or the user name.
- **`n`**: set when two or more listed rooms carry the same name (compared without case and surrounding spaces; rooms without a name count as one name). They are numbered 1, 2, … in `rooms` order, and apps show the number after the name: "Music server (1)", "Music server (2)". Two accounts on one server are told apart this way without showing who they are.
- **Per room**: the active device, the playback state, the uploaded cover, groups (only players of one room play along), the queues players relay. A `state` with `playing: true` makes its player the room's active device and pauses only the room's previous active device. A player sees `active` and `follower` in `devices` only for its own room. Shared settings stay the same for the whole hub.
- **`transfer`**: the active device of the target's room hands over. If that room has no active device, the device that played last in another room does, which is refused with `server_mismatch` unless the two share the music server.
- **Web remotes** have no server: they get every room's `state` and choose which room they show. The **default room** is the room of the device that started playing last, else the first in `rooms`.

Test value (the token of the [server key test vector](#server-keys), `0123456789abcdef0123456789abcdef0123456789abcdef`; checked by `test/rooms.test.ts`). The players connect in this order:

| Player | Address · user | `serverName` | Server keys | Room |
|---|---|---|---|---|
| PC | `https://Music.Example.com:4533/navidrome/` · ` Alice `, alternate `http://192.0.2.20:4533/navidrome` | `Server A` | `aeb898a40daab0329dcebcc2a3d0fbb27614e59b05750dc805232be20a5ae3d7`, `5a80d5bd71793e7a0d977d019065172649b89ce32e04b04bd5beb53168af2e23` | `r-5a80d5bd7179` |
| TV | `http://192.0.2.20:4533/navidrome` · `alice` | none | `5a80d5bd71793e7a0d977d019065172649b89ce32e04b04bd5beb53168af2e23` | `r-5a80d5bd7179` |
| Phone | `https://other.example.com/` · `alice` | none | `0d955ec0cd18f7035645594292895177c061d8cf8614ed1ee2bc698f7071d426` | `r-0d955ec0cd18` |

`rooms` is then `[{ "id": "r-5a80d5bd7179", "name": "Server A", "active": null }, { "id": "r-0d955ec0cd18", "active": null }]`: the apps show "Server A" and "Music server". If the phone sends `serverName: "Server A"` too, both rooms get the name and `n` 1 and 2: "Server A (1)", "Server A (2)". The PC and the phone can play at the same time; Play on the TV pauses the PC.

## Update notice

The hub looks up the newest released version of itself on GitHub (`GET https://api.github.com/repos/Psysonic/psysonic-hub/releases/latest`, which leaves out release candidates and drafts) about a minute after it starts and then once a day. It never updates itself.

- When that version is higher than the hub's own, web remotes get `update` `{ version, current, url }`: `version` is the new version (`"0.5.0"`), `current` the hub's own, `url` the release notes on GitHub. It comes in `welcome` and, when the hub finds it while the page is open, as an `update` message. Players do not get it.
- Versions compare as `MAJOR.MINOR.PATCH` (`0.10.0` is higher than `0.9.9`). A hub that runs a release candidate counts the final version of it as newer (`0.5.0` over `0.5.0-rc.2`). The image of a release candidate knows it is one: its version, also in `GET /health` and the page's footer, is the candidate's (`0.5.0-rc.2`), not the final version its `package.json` already has.
- No answer, an error or a version that is not higher: no `update`, and the next look the following day. The notice stays until the hub runs the new version; it cannot be dismissed, because the hub and the apps work best on the same version.
- `HUB_UPDATE_CHECK=off` switches the lookup off: the hub then makes no request to GitHub at all. `GET /health` never says whether an update exists.

Fixed test cases: `test/update-check.test.ts`.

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

## Listening statistics

Devices whose user switched it on send their listens to the hub, which keeps them in one database for all devices (`stats.db` in the data dir). Every request takes the web login session or `Authorization: Bearer <device token>`, never the API tokens. Any origin may call, without credentials, as for Quick Connect. A hub without this feature answers `404`. The shapes are in `shared/stats.ts`.

| Request | Answer |
|---|---|
| `GET /stats/status` | `{ "available": true, "epoch", "plays", "backups" }`, or `{ "available": false }` without a data dir |
| `POST /stats/plays` `{ device, epoch, plays }` | `{ "ok": true, "epoch", "stored", "known", "rejected" }` |
| `GET /stats/overview?year=&device=` | everything the overview page shows for one year |
| `GET /stats/nerd?device=` | single findings over all years, for the page's nerd corner |
| `GET /stats/nerd/report?name=&device=` | the whole report behind one of them, such as `race` (names and shapes: `StatsNerdReports` in `shared/stats.ts`) |
| `GET /stats/history/year?year=` | the year over all devices for the player statistics in an app: totals, listens per day, first and last year |
| `GET /stats/history/days?limit=` | the latest days with music, newest first (at most 90) |
| `GET /stats/history/day?date=` | the listens of one local day (`YYYY-MM-DD`), newest first |
| `GET /stats/history/recap?year=` | the numbers of the yearly recap |
| `GET /stats/backup` | the database as a file |
| `POST /stats/restore` | restores a daily backup (`{ "name" }`) or a sent file (`application/vnd.sqlite3`): `{ "ok": true, "plays", "rejected" }`. 400 `newer_backup` when a newer hub made it, `not_a_backup` when it cannot be read, 409 `restoring` while another one runs |
| `POST /stats/delete` `{ "confirm": true }` | deletes all listens and their backups |

**Sending.** Store a listen on the device first, then send it; keep it until the hub answered. At most 500 listens and 1 MB per request. `id` names the listen on this device for good, so sending it again changes nothing: after a lost answer, send again. `rejected` listens are unusable (no title, impossible time); do not send them again, but tell the user how many there were.

**Epoch.** It marks the stored listens and changes when they were replaced (a new database, a restored backup). `POST /stats/plays` with another epoch answers `409 { "error": "epoch_changed", "epoch" }` and stores nothing. The device then sends everything its user agreed to again, with the new epoch. Deleting keeps the epoch, so deleted listens do not come back.

**Consent.** Nothing is sent unasked: the switch is off by default and belongs to the device. When it is turned on and older listens exist, ask whether they go along; the same after it was off for a while, and for another hub.

**Duplicates.** Two devices can report the same listen. Same artist, same title, and starts closer together than the track is long count once. Each listen takes at most one report per other device, the one that starts nearest. Every listen of a single device counts, also in a loop. Two entries of an imported Last.fm history are doubles only with the same title and the same start. Against an import, the artist also matches when one side names only the main artist and the other adds guests, and the listen a device reported is the one that counts.

### Importing a listening history

A history from Last.fm or Navidrome can be taken over once, started on the web page. The hub talks to neither: a connected app that is signed in there does. `<source>` is `lastfm` or `navidrome`; each is an import of its own. All requests are `POST` with a JSON body.

1. The page calls `/stats/import/<source>/start`. The hub sends `{ "t": "stats-import", "id": "…", "source": "…" }` to every connection; ignore it if you cannot read that history. The page offers Navidrome only while an app is connected that sent `playHistory: true`.
2. The app answers with `/stats/import/<source>/claim`: `{ id, device: { id, name }, user, serverKeys }`, where `user` is the account there. For Navidrome, `serverKeys` names the music server as in `hello` (see [Server keys](#server-keys)): the same user name on another server is another account, and the hub then starts over instead of mixing two histories. The first app gets the job. The answer holds `before`: the start of the oldest entry the hub already has from this account, or `null`. Go on from there, including that second.
3. The app sends the history, newest entries first, with `/stats/import/<source>/plays`: `{ id, plays, total, last }`, at most 500 plays per request. A play looks like one in `/stats/plays`. Its `id` must be the same whenever the same entry is sent, so build it from what the source says (for Last.fm time, artist and title, for Navidrome time and track ID). `total` is the number of entries from where this run started, `last: true` marks the end. Send an entry nothing is known about any more (its track is gone) with `id` and `startedAt` only: the hub cannot use it, but counts it, and the page shows how many there were. Leave out what the user excluded from scrobbling. Import only while the user lets this device share its listens with the hub (see Consent), also in the middle of a history.
4. If the source fails for good, send `/stats/import/<source>/failed`: `{ id, reason }` with `sign_in` or `source_down`.

An answer with status 409 and `import_gone` means the check was stopped, started again, or belongs to another app: stop sending. An interrupted check keeps what arrived and goes on after the next `start`.

The entries count only after the page calls `/stats/import/<source>/apply`. `/stats/import/<source>/cancel` drops them, `/stats/import/<source>/remove` takes a finished import back without touching the listens of the devices or the other import. `GET /stats/import` returns the state of both, by source.

Entries that belong to the same play count once: a listen of Psysonic comes before an imported one, and between two imports the one taken over first. Each listen stands for at most one entry of each source, so a track played three times in a row stays three plays.

## Close codes

4001 hello timeout, 4002 bad JSON, 4003 hello first, 4004 unsupported protocol, 4005 unauthorized (also: the web login this socket belongs to was signed out or expired), 4006 bad deviceId, 4007 too many devices, 4008 replaced by a newer connection of the same device, 4010 too many connections, 4011 this address is locked out after repeated failures, 4012 message rate exceeded (the hub allows about 30 messages per second per connection; a cover image counts as ten).

## Connecting by QR code

The web page's Settings show the hub address and the device token, and, once the token is shown, both as a QR code for apps that can scan one. The code holds

```text
psysonic-hub://connect?v=1&url=<hub address>&token=<device token>
```

with `url` and `token` URL-encoded. An app reads `url` as the hub address (the page's own origin, e.g. `https://hub.example.com` or `http://192.168.1.5:5533`) and `token` as the device token, and ignores codes with another scheme or a `v` it does not know. The custom scheme means a phone's camera app does not open it, so the token does not end up in a browser history. A regenerated token makes old codes useless.
