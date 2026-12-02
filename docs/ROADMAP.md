# Roadmap

Planned or under consideration, roughly in this order:

- **Webhooks:** the hub calls a URL you configure when the track, play state or active device changes (Home Assistant, n8n, scripts).
- **Config export and backup:** Psysonic exporting its settings as JSON, and the hub keeping scheduled, off-site copies per device with a "restore from hub" option on a fresh install. Depends on the settings refactoring planned in Psysonic.
- **Library analysis sharing:** devices on the same music server sharing the results of heavy analysis instead of each redoing it.
- **Ideas:** MQTT / Home Assistant discovery, a small activity history, per-device tokens.
