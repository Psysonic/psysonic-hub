## Try the release candidate

This is a test version. Its image is `ghcr.io/psysonic/psysonic-hub:{full_version}`; `latest` and `{previous_minor}` stay on the last release. To try it, set `image:` in your `compose.yaml` to that tag and run `docker compose pull && docker compose up -d`. Set it back to the tag you had before, such as `{previous_minor}` or `latest`, to return.
