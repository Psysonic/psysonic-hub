# Changelog

Every version has its own section. The section of a version becomes the text of its release draft. Changes that are not released yet collect under `## [Unreleased]`. The release workflow turns `[Unreleased]` into the next version's section; after the release, main gets that section through a pull request.

## [Unreleased]

### Added

- Google Cast receivers discovered by Psysonic for Android appear in Play On. Select a speaker or TV to move playback there, and hover over the active receiver to see which phone is casting.

### Fixed

- The web player clock continues updating after seeking.

### Changed

- The README links all four other Psy Suite apps and shows the wordmark as its heading, like the other apps.
- The hub has its own app icon, used for the browser tab and when the web remote is added to a phone's home screen, where it is now called "Psysonic Hub".
- The web remote shows the Psysonic Hub wordmark instead of the Psysonic wordmark with a "Hub" label.
- The Docker image moved to `ghcr.io/psysonic/psysonic-hub`. If you run the hub, change `image:` in your `compose.yaml` to `ghcr.io/psysonic/psysonic-hub:0.4`.
- Server keys (how the hub tells whether two devices use the same music server and account) are now salted with the hub's device token and hashed slowly, so a key no longer gives away the server address or the user name. Devices need a Psysonic version that uses the new keys; a device on an older version counts as a different server until it is updated.
- Release images are tagged `X.Y.Z`, `X.Y` and `latest`; builds of the main branch are tagged `main`.
- Every release now comes with release notes on GitHub.
- The package states its license: GPL-3.0-only.

## [0.3.1] and earlier

Released as tags without release notes; see the commit history.
