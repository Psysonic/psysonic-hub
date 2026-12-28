# REST API

For automations. It translates requests into the same commands the apps use, and reports what the playing device last told the hub. It never contacts your music server.

## Authentication

Send `Authorization: Bearer <token>`.

| Token | Allows |
|---|---|
| `API_TOKEN` | everything, including control (`POST`) |
| `API_TOKEN_READONLY` | `GET` endpoints only |
| device token (`HUB_TOKEN` or the generated one) | `GET` endpoints only |

`GET` endpoints also accept `?key=<API_TOKEN_READONLY>` for clients that cannot send headers. The full-control token is never accepted in a URL. Requests are limited to 600 per minute per client address.

The device token itself is read and regenerated at `/settings/token` (`GET`, and `POST` to regenerate), for the web page's Settings. It accepts the web login session or the device token, never the API tokens; regenerating disconnects every device signed in with the old token, and answers `409 token_from_env` when `HUB_TOKEN` sets it.

The web password is shown and changed at `/settings/password`, also for the web page's Settings and never with the API tokens. `GET` says who signs in and where the password comes from. `POST {current, next}` changes it; only the signed-in page may do that, and a wrong `current` counts towards the lockout. It answers `403 wrong_password`, `400 password_too_short` (12+ characters), `password_too_long`, `password_too_common` or `password_same_as_token`, and `409 no_data_dir` without a data dir. Every other login session ends. Without a password (token mode) the device token may `POST {user, next}` once to set the first one.

Errors are JSON: `{"error": "<code>"}` with the usual status (400, 401, 403, 404, 409, 413, 429).

The shared listening statistics under `/stats/` are for the web page and the Psysonic apps. They take the web login session or the device token, never the API tokens; see "Listening statistics" in [PROTOCOL.md](PROTOCOL.md).

## Read

### `GET /api/state[?room=<id>]`

```json
{
  "server_time": "2026-10-23T18:04:11.482Z",
  "room": "r-5a80d5bd7179",
  "rooms": [
    { "id": "r-5a80d5bd7179", "name": "Server A", "active": "desk-1a2b" },
    { "id": "r-0d955ec0cd18", "active": null }
  ],
  "active_device": { "id": "desk-1a2b", "name": "Psysonic Desktop", "kind": "desktop" },
  "playing": true,
  "track": {
    "id": "7f3c...",
    "title": "Love of Mine",
    "artist": "Benson Boone",
    "album": "Fireworks & Rollerblades",
    "album_id": "a1",
    "artist_id": "b2",
    "duration_sec": 203,
    "cover_url": "https://hub.example.com/api/cover?track=7f3c...&v=3f9a"
  },
  "position_sec": 46.2,
  "volume": 0.74,
  "shuffle": false,
  "repeat": "off",
  "devices": [
    { "id": "desk-1a2b", "name": "Psysonic Desktop", "kind": "desktop", "active": true, "room": "r-5a80d5bd7179" },
    { "id": "lap-9z8y", "name": "Psysonic laptop", "kind": "desktop", "active": false, "room": "r-0d955ec0cd18" }
  ]
}
```

Each music server + account is a room with its own playback ([Rooms](PROTOCOL.md#rooms)). The state is that of one room: `room` names it, `rooms` lists them all with each room's active device, and `active` in `devices` marks the active device of each device's room. Without `room` the answer is about the default room, where playback started last; `?room=<id>` asks for another one (`404 unknown_room` if there is none). `active_device`, `playing`, `track` and the position all belong to that room.

`position_sec` is already advanced to the moment of the request while playing. `cover_url` is `null` when the track has neither an uploaded cover nor a cover art id. Without `HUB_PUBLIC_URL` the URL is relative (`/api/cover?...`).

### `GET /api/devices`

`{ "devices": [ ... ] }` — the players (web remotes are not listed).

Add `?playback=1` to include each device's `playback` object with `playing`, `track`, `position_sec`, and `volume`. A device that has not reported playback returns `null`. Group followers show their leader's playback. Cast receivers may also provide a stable `cast_id` across different casting phones.

### `GET /api/queue[?room=<id>]`

Returns the active player's latest queue window in the requested room or the default room.

```json
{
  "room": "r-5a80d5bd7179",
  "device": "desk-1a2b",
  "queue": {
    "index": 10,
    "offset": 10,
    "total": 12,
    "tracks": [
      { "id": "song-10", "title": "Current track", "durationSec": 203 },
      { "id": "song-11", "title": "Next track", "durationSec": 178 }
    ]
  }
}
```

`index` is the current absolute position (zero-based, or `-1` when unset).
The absolute position of each returned track is `offset` plus its position in `tracks`.
Use positions greater than `index` for Up Next. The player supplies a window of up to 300 tracks.
`queue` is `null` if no active player has reported one. An unknown room returns `404 unknown_room`.

### `GET /api/library?kind=<kind>[&room=<id>]`

Browse the music library through a connected player in the selected room. Omit `room` to use the default room.

| Kind | Parameters | Result |
| --- | --- | --- |
| `search` | `query` | `songs`, `albums`, and `artists` |
| `albums` | Optional `offset`, `sort` | `albums` and `more` when another page may be available |
| `artists` | Optional `offset` | `artists` and `more` when another page is available |
| `playlists` | None | `playlists` |
| `album`, `playlist` | `id` | `item` and `songs` |
| `artist` | `id` | `item` and `albums` |

For album and artist pages, start with `offset=0` and advance by the number of items returned while `more` is true.
Album sort options are `newest` (default), `recent`, `frequent`, `random`, `alphabeticalByName`, `alphabeticalByArtist`, and `starred`.
Search returns the player's bounded set of matches. Song, album, and playlist IDs can be passed to `POST /api/play-item` for a device on the same music server and account.

Invalid requests return `400`. An unknown room returns `404`. If the player disconnects or none is available, the response is `503`. A busy relay returns `429`, a lookup failure returns `502`, and a timeout returns `504`.

### `GET /api/art?id=<coverArt>[&size=<px>][&room=<id>]`

Library artwork for a cover art id from a `browse-result`, as used by the web page. The hub has no music-server access, so a connected player fetches it: one of `room`, else one of the default room; the hub keeps recent images in memory (48 MB). `size` is rounded up to 96, 160, 300 or 600. `404` when no player is connected or there is no artwork.

### `GET /api/cover[?track=<id>]`

The current track's cover image (`image/jpeg`, `image/png` or `image/webp`) with an `ETag`, or `404` when there is none. With `track` it only answers if that is the current track. The playing device uploads it, so it can arrive a moment after the track starts. Without an upload (the hub restarted, or the device reconnected mid-track) the hub fetches the track's artwork through a connected player like `GET /api/art`; it waits at most 3 seconds for that and answers `404` otherwise.

### `GET /api/events`

A live stream (Server-Sent Events). The first event is the current state, then another after every change:

```
event: state
data: { ...same JSON as /api/state... }
```

The stream follows the default room.

Position is not streamed continuously: extrapolate from `position_sec` and `server_time` while `playing` is true. A comment line (`: ping`) is sent every 20 seconds.

## Control (needs `API_TOKEN`)

All bodies are JSON. By default a command goes to the active device of the default room (see `GET /api/state`); add `"device": "<id or name>"` to target another player. A name may be partial and any case: `"laptop"` finds "Psysonic laptop". If a partial name fits several players the answer is `409 ambiguous_device` with a `matches` list; if it fits none, `404 unknown_device`. If nothing is active the answer is `409 no_active_device`.

| Request | Body |
|---|---|
| `POST /api/play`, `/pause`, `/toggle`, `/next`, `/prev` | none |
| `POST /api/play-item` | `{"kind": "song", "id": "<library ID>", "device": "Laptop"}`. Also accepts `album` and `playlist`. Mode defaults to `play` (replace the queue). Use `next` or `add` to queue the item. For `play`, an optional zero-based `index` selects the starting track. |
| `POST /api/seek` | `{"positionSec": 90}` or `{"delta": -10}` |
| `POST /api/volume` | `{"volume": 0.5}` (0 to 1) or `{"delta": 0.05}`. Phones and TVs set their volume with their own buttons: for them the answer is `409 volume_on_device` (Cast receivers can be set) |
| `POST /api/shuffle` | `{"value": true}`, `false` or `"toggle"` |
| `POST /api/repeat` | `{"value": "off"}`, `"all"`, `"one"` or `"cycle"` |
| `POST /api/transfer` | `{"device": "Laptop"}` — move playback there. Answers `409 server_mismatch` if that device uses a different music server or account. The handoff itself is asynchronous (the playing device saves its queue first), so check `/api/state` afterwards |
| `POST /api/command` | `{"action": "...", "args": {...}, "device": "..."}` (any of the above by name) |

Relative values (`delta`, `"toggle"`, `"cycle"`) start from what **the targeted device** last reported, not from the active device. If that device has not reported the needed value yet, the answer is `409 device_state_unknown` (an absolute value always works).

Success: `{"ok": true, "target": {"id": "...", "name": "..."}}`.

The play-item action uses IDs from the target player’s music library. A successful response means the hub dispatched the command. The target resolves the item and starts playback asynchronously. The generic command endpoint accepts the same arguments under `"action": "playItem"`.

## Examples

```sh
HUB=http://hub.local:5533
curl -s -H "Authorization: Bearer $API_TOKEN" $HUB/api/state
curl -s -X POST -H "Authorization: Bearer $API_TOKEN" $HUB/api/next
curl -s -X POST -H "Authorization: Bearer $API_TOKEN" -d '{"delta":-10}' $HUB/api/seek
curl -s -X POST -H "Authorization: Bearer $API_TOKEN" -d '{"device":"Laptop"}' $HUB/api/transfer
curl -N -H "Authorization: Bearer $API_TOKEN_READONLY" $HUB/api/events
```

## Building a media player tile (for example in Home Assistant)

Everything a "mini player" needs is available:

- **Now playing, cover, position, volume, shuffle, repeat:** `GET /api/state`, or `GET /api/events` for push updates (poll `/api/state` every few seconds if streaming is inconvenient).
- **Cover art:** `track.cover_url` (set `HUB_PUBLIC_URL`). It needs credentials: send the read-only token as a header, or append `?key=<API_TOKEN_READONLY>` where headers are impossible.
- **Buttons and sliders:** `play`/`pause`/`toggle`, `next`, `prev`, `seek`, `volume`, `shuffle`, `repeat`.
- **Source picker:** `devices` in the state, and `POST /api/transfer`.
