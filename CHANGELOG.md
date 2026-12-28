# Changelog

Every version has its own section. The section of a version becomes the text of its release draft. Changes that are not released yet collect under `## [Unreleased]`. The release workflow turns `[Unreleased]` into the next version's section; after the release, main gets that section through a pull request.

## [Unreleased]

### Fixed

- The Statistics page shows the covers of recently played tracks and of albums you have not played for a long time. Before, only the track playing now had one.

## [0.6.0] - 2026-12-28

### Added

- Automations can play or queue a song, album, or playlist on a Psysonic player by library ID through the REST API.
- The REST device list can include each player's current track, playback position, and volume.
- Automations can read the Up Next queue and browse or search the music library through the REST API.
- Listening statistics for all your devices together, on a new Statistics page: totals, a calendar, recently played tracks, top artists, albums and tracks, times of day, records, and albums you have not played for a long time. A device only sends its listens after you switch that on in Psysonic. The hub makes a daily backup and keeps the last seven; under Settings you can download, restore, or delete the data.
- A nerd corner on the Statistics page with findings over all your years, such as the artist you came back to after the longest break, your longest loop, the track you skip most, and your favorite decade. Each finding opens its whole report: rankings, charts, timelines, and a listening clock for the week.
- Your listening history from Last.fm and from Navidrome (0.64 or newer) can be taken over into the statistics once, under Settings. A connected Psysonic that is signed in there fetches it, listens the hub already knows do not count twice, and each import can be removed again.

### Changed

- Running the hub without Docker needs Node.js 22.16 or newer.
- The next release is 0.6.0, not 0.5.2: the listening statistics are a new feature.

### Fixed

- The web page can be open in several tabs of the same browser. They no longer disconnect each other every second.
- Signing in to the web page works behind Traefik. Before, the page answered a correct password with "session ended", because Traefik announces the live connection as `wss` and the hub only accepted `https`.
- The `compose.yaml` from the quick start installs the current version. Before, it still named 0.4, so a new setup got an old hub.

## [0.5.1] - 2026-12-13

### Changed

- Updated dependencies: ws 8.23.1, i18next 27.2.11, prettier 3.10.2, @types/node 26.6.11 and actions/setup-node 7.2.0.

## [0.5.0] - 2026-12-08

### Added

- Change the web password in the web page under Settings, without editing `.env` or restarting. The page suggests a strong password on request, shows how strong yours is and warns when the current one is easy to guess. You stay signed in, other browsers are signed out, and the Psysonic apps are not affected.
- No password in `.env` needed: sign in once with the device token and set a user name and password under Settings.
- Forgot the password? The sign-in page explains the way back in: a new `HUB_PASSWORD` in `.env` replaces the one set in the page.
- Several music servers or accounts on one hub: each one plays on its own. Play on one server no longer pauses a device that plays from another. Play On shows one group per server, named as the server is named in Psysonic ("Music server" when it has no name, numbered when two have the same name). The remote shows one server at a time; a tap on a device of another server or on "Show in remote" switches to it, and no music moves between servers. Apps and the API learn the rooms from the hub (`rooms` in docs/PROTOCOL.md, `?room=` in docs/API.md).
- The web page tells you when a new hub version is out. A button next to the connection status opens a small window with a link to the release notes and the command that updates the hub. The hub looks on GitHub about a minute after it starts and then once a day; release candidates do not count. `HUB_UPDATE_CHECK=off` in `.env` turns the lookup off.

### Changed

- The "looks guessable" warning for the web password no longer flags long passphrases, and it says how to change the password in the web page.
- The next release is 0.5.0, not 0.4.4: several music servers on one hub and the web password in the page are new features.
- Play On lists the devices in one column at every width, with Play along at the end of the device's row. Before, a wider window showed two columns that ran over the edge of the card as soon as a device offered Play along, and cut the names short.
- Cast receivers are listed in a group of their own below the apps, each with the phone or tablet it casts through, so a tap on a receiver is not mistaken for the TV app on the same screen.

### Fixed

- Pressing Play on a device while Play On is still switching to another one no longer leaves two devices playing. The newest Play wins, the switch is cancelled, and the web page says which device plays now.
- Play On's labels and messages are translated into all 16 languages. Before, every language except English and German showed them in English. The Play along button's name for screen readers and voice control now contains the words it shows.
- The notes of a release candidate name its own image (`X.Y.Z-rc.N`) and say how to go back. Before, they named the image of the final version, which only exists once that version is released.
- The notes of a release candidate name the tag of the last release as the way back (`0.4` for 0.5.0-rc.1). Before, they named the candidate's own `X.Y` tag, which only exists once that version is released.
- A release candidate's hub reports its own version (`0.5.0-rc.1`) in the footer and in `/health`, and sees the final version as an update. Before, it reported the final version and never showed the update notice for it.
- The suggested web password is always one the page rates strong. Before, about 1 in 40,000 suggestions contained a run like "AAA" and was rated one step lower.
- Play pressed on a device while the device you moved playback to is still loading also wins now. Before, the loading device started anyway a moment later and paused the one you pressed Play on.
- A device that switches to a music server without a name is grouped under "Music server" in Play On. Before, its group kept the name of the server it came from.
- An app on one music server no longer shows the queue or the playing device of another music server on the same hub. Apps learn the active device and the queues of their own server only; the web page still shows every server.
- Moving playback to a Cast receiver works more often: when the receiver does not start within 8 seconds, the hub asks the phone once more. Before, the switch failed when Android briefly lost the receiver right after the phone selected it, and the app noticed only after 20 seconds. While the receiver starts, Play On says "Connecting via" the phone instead of only "via".

## [0.4.3] - 2026-12-06

### Changed

- Play On is clearer about groups. The playing device says "Playing", or "Leads group" while others play along. Devices that can join have a "Play along" button instead of a check box. A tap on a device always moves playback there and ends a group.
- New versions can come out as a release candidate first. Its image is only tagged `X.Y.Z-rc.N`, so `latest` and `X.Y` stay on the last release until the version is final.

### Fixed

- Play On says when a switch did not happen, and why. Before, nothing showed and the old device simply kept playing.
- Switching away from a device that does not answer the hub's handoff request works. After a few seconds the hub pauses that device and starts the new one where playback was. Before, the switch was cancelled and the old device kept playing.
- Ticking a device's box in Play On while a Cast receiver or TV plays no longer makes that device play along with it. Only a Psysonic app on a desktop or phone can lead a group.

## [0.4.2] - 2026-12-03

### Fixed

- The web page shows the playing track's cover again after the hub restarts or the playing phone reconnects. Before, it showed a music note until the next track.

## [0.4.1] - 2026-12-03

### Fixed

- Psysonic on the desktop and on phones can confirm a TV's sign-in code. The hub turned these requests away before.

## [0.4.0] - 2026-12-03

### Added

- Google Cast receivers discovered by Psysonic for Android appear in Play On. Select a speaker or TV to move playback there, and hover over the active receiver to see which phone is casting.
- TVs can sign in to the hub with a six-digit code: the TV shows the code, and you confirm it under Sign in a TV on the hub's settings page. No token typing with a remote.
- TVs appear as their own kind of device in Play On.
- The web page's footer shows the hub's version and the new slogan, "Unleash your Music".
- A Cast receiver that several phones on the same network find is listed once.

### Fixed

- The web player clock continues updating after seeking.
- The hub no longer changes the volume of a phone or TV. On those devices the app's volume could then not be raised again with the device's own buttons. The volume slider is greyed out for them with a hint to use the device; Cast speakers can still be set.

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
