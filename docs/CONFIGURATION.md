# Configuration

The hub reads its settings from the `.env` file next to `compose.yaml` (start from [`.env.example`](../.env.example)). After a change, run `docker compose up -d` again.

## Settings

| Variable | Required | What it does |
|---|---|---|
| `HUB_TOKEN` | no | The device token the Psysonic apps sign in with, 16+ characters. Without it the hub generates one (see above); when set, it always wins and cannot be regenerated from the page. |
| `HUB_USER`, `HUB_PASSWORD` | no | Web page login. Password 10+ characters. If unset, the page asks for the device token, and the first password can be set under Settings. A password changed in the page is kept (hashed) in the data volume and replaces these until you change them: a new `HUB_USER` or `HUB_PASSWORD` here wins again, which is the way back in if you forgot the page's password. |
| `API_TOKEN` | no | Full control over the REST API. 24+ characters. API control is off without it. |
| `API_TOKEN_READONLY` | no | Read-only API access (state, devices, cover art, events). |
| `HUB_PUBLIC_URL` | no | Makes `cover_url` in the API an absolute link, e.g. `https://hub.example.com`. |
| `HUB_TRUST_PROXY` | no | `1` when a reverse proxy is in front (real client address and https come from `X-Forwarded-*`). |
| `HUB_ALLOWED_ORIGINS` | no | Extra browser origins allowed to open the web socket. |
| `HUB_CORS_ORIGINS` | no | Browser origins allowed to call `/api` from another site. |
| `HUB_SERVER_CHECK` | no | `off` to allow handing playback between devices on different music servers or accounts (default: refused, because the queue travels through the music server). If two devices reach the same server by different addresses, give each the other's address as its alternate address instead. |
| `HUB_UPDATE_CHECK` | no | `off` to stop the hub from looking up new versions on GitHub (default: once a day; the web page then shows a notice when a new version is out). |
| `HUB_YIELD_TIMEOUT_MS` | no | How long the playing device may take to save its queue during a handoff before the hub pauses it and starts the target from the last known state. Default `10000`. |
| `HUB_MAX_CONNECTIONS`, `HUB_MAX_CONNECTIONS_PER_IP` | no | Open connections in total and per address. Default `64` and `16`. |
| `HUB_BIND` | no | Address to listen on outside Docker (default all). |
| `HUB_TOKEN_FILE`, `HUB_PASSWORD_FILE`, `API_TOKEN_FILE`, `API_TOKEN_READONLY_FILE` | no | Read that secret from a file instead (Docker secrets). |
| `PORT`, `MAX_DEVICES` | no | Default `5533` and `16`. |

Generate secrets with `openssl rand -hex 24`.

## What is synced

Settings sync works in categories you switch on from the web page: playback (crossfade, AutoDJ, gapless...), volume normalization, lyrics, appearance, equalizer and keybindings. Server addresses and credentials are never shared.
