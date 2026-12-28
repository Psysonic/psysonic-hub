# Contributing to Psysonic Hub

Thanks for helping. The hub is small on purpose: it relays messages between your own Psysonic devices and keeps no music, no library and no music-server credentials. Changes that keep it that way are the easiest to accept.

## Before you write code

- **Bugs:** open an issue with the bug template first, unless the fix is obvious and small.
- **Features and anything visible** (the web remote, the protocol, new settings): open an issue first and describe the use case. The look of the web remote is decided by the maintainers, so agree on it before building it.
- **Security problems:** never in a public issue; see [SECURITY.md](SECURITY.md).

## Run it locally

You need Node.js 22.16 or newer (CI uses the current release).

```sh
npm ci --ignore-scripts
npm run build                     # the web remote, into web/dist
HUB_TOKEN=a-long-test-token-123 HUB_USER=me HUB_PASSWORD=a-long-password npm run dev
npm run dev:web                   # the web remote with hot reload, talking to the hub on :5533
```

- `server/` is TypeScript run directly by Node, no build step.
- `web/` is the web remote: React and TypeScript, built with Vite, styled with Psysonic's theme tokens.
- `shared/protocol.ts` holds the message types both use; the wire protocol is described in [docs/PROTOCOL.md](docs/PROTOCOL.md), the REST API in [docs/API.md](docs/API.md).
- `tools/remote.ts` is a tiny command-line remote and `tools/fakeplayer.ts` a fake second player, handy for trying things without another device.

## Checks

```sh
npm run check                     # typecheck, lint, format check and all tests
```

The same checks run on every pull request (Linux). Two server tests check Unix file permissions and signals and only pass on Linux or macOS.

## Pull requests

- One topic per pull request, against `main`.
- Add a line under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md) (`### Added`, `### Changed` or `### Fixed`), written for users. CI fails without it.
- Keep the protocol backwards compatible where you can: older apps and older hubs meet each other. If a message changes, update `docs/PROTOCOL.md` in the same pull request.
- New behaviour needs a test (`test/` for the server, `*.test.ts(x)` next to the code for the web remote).
- Code, comments, commit messages and documentation are in English. Translations of the web remote live in `web/src/locales/`.
- Actions in workflows are pinned to a commit hash with the version as a comment.

Releases are made by the maintainers from GitHub Actions; the version number and the changelog section are handled there.

## License

Psysonic Hub is licensed under the GNU General Public License v3.0. By contributing you agree that your contribution is licensed under the same terms.
