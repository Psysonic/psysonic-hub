<!-- psy-suite:start -->
<p align="center"><sub>Part of the <b>Psy Suite</b></sub></p>
<table align="center">
  <tr>
    <td align="center" valign="top" width="25%">
      <a href="https://github.com/Psysonic/psysonic"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Psysonic/psysonic/main/.github/psy-suite/psysonic-dark.svg"><img src="https://raw.githubusercontent.com/Psysonic/psysonic/main/.github/psy-suite/psysonic-light.svg" alt="Psysonic" height="28"></picture></a><br>
      <sub>Desktop music player for Navidrome and Subsonic</sub>
    </td>
    <td align="center" valign="top" width="25%">
      <a href="https://github.com/Psysonic/psysonic-mobile"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Psysonic/psysonic-mobile/main/.github/psy-suite/psysonic-mobile-dark.svg"><img src="https://raw.githubusercontent.com/Psysonic/psysonic-mobile/main/.github/psy-suite/psysonic-mobile-light.svg" alt="Psysonic Mobile" height="28"></picture></a><br>
      <sub>Psysonic on iPhone, iPad and Android (beta)</sub>
    </td>
    <td align="center" valign="top" width="25%">
      <a href="https://github.com/Psysonic/PsyTags"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Psysonic/PsyTags/main/.github/psy-suite/psytags-dark.svg"><img src="https://raw.githubusercontent.com/Psysonic/PsyTags/main/.github/psy-suite/psytags-light.svg" alt="PsyTags" height="28"></picture></a><br>
      <sub>Tag editor with automatic album tagging</sub>
    </td>
    <td align="center" valign="top" width="25%">
      <a href="https://github.com/Psysonic/PsyAudio"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Psysonic/PsyAudio/main/.github/psy-suite/psyaudio-dark.svg"><img src="https://raw.githubusercontent.com/Psysonic/PsyAudio/main/.github/psy-suite/psyaudio-light.svg" alt="PsyAudio" height="28"></picture></a><br>
      <sub>Bit-perfect CD ripper and audio converter</sub>
    </td>
  </tr>
</table>
<!-- psy-suite:end -->

<br><br>
<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/psy-suite/psysonic-hub-dark.svg">
    <img src=".github/psy-suite/psysonic-hub-light.svg" alt="Psysonic Hub" width="360">
  </picture>
</h1>

Psysonic Hub connects your [Psysonic](https://github.com/Psysonic/psysonic) apps. Start a song on your desktop, continue it on your phone, control any device from any other, and keep your settings the same everywhere.

The hub is a small service you run yourself, in one Docker container. Psysonic works without it; you only need it if you want your devices to work together.

![The hub's web remote: the playing track with its cover, the controls, the devices and what plays next](docs/screenshot.png)

## What it does

- **Hand over playback** between your devices, with the queue and the position.
- **Remote control** from the hub's web page on any phone or browser. It installs as an app on Android and iOS.
- **Shared settings** such as playback, equalizer and appearance, only the parts you switch on.
- **Home Assistant and automations** through a REST API.

The hub never plays audio, never talks to your music server and stores no passwords for it.

## Quick start

You need a computer that is always on (a NAS, a home server, a Raspberry Pi) with Docker.

```sh
mkdir psysonic-hub && cd psysonic-hub
curl -O https://raw.githubusercontent.com/Psysonic/psysonic-hub/main/compose.yaml
curl -o .env https://raw.githubusercontent.com/Psysonic/psysonic-hub/main/.env.example
# open .env and set HUB_USER and HUB_PASSWORD (or set the password later in the web page)
docker compose up -d
```

1. Open `http://<your-server>:5533` and sign in.
2. Under **Settings** you find the hub address and the device token, and a QR code for your phone.
3. In Psysonic, open **Settings → Integrations → Realtime hub** and enter both.

**Update:** `docker compose pull && docker compose up -d`

## Web password

- **Change it** under **Settings → Web sign-in**. You stay signed in; other browsers are signed out. The Psysonic apps keep working.
- **No password in `.env`?** Sign in with the device token from the hub's log, then set a user name and password under **Settings**.
- **Forgot it?** Put `HUB_USER` and a new `HUB_PASSWORD` in `.env` and run `docker compose up -d`. The new password replaces the one set in the page.

## More

- [All settings](docs/CONFIGURATION.md)
- [Using the hub outside your home network](docs/REVERSE-PROXY.md): HTTPS reverse proxy or VPN
- [REST API for Home Assistant and scripts](docs/API.md)
- [Security](SECURITY.md) and how to report a vulnerability
- [Contributing](CONTRIBUTING.md) and [what is planned](docs/ROADMAP.md)

## License

Psysonic Hub is licensed under the GNU General Public License v3.0. See [LICENSE](LICENSE) for the full license text.
