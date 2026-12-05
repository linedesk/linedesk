# Heroku (heroku.yml): the web process is the all-in-one image published on each release (API, web app and Caddy;
# docs/self-hosting.md "All-in-one image"). Heroku builds this file instead of the repository's Dockerfile, so it
# needs no BuildKit and no build time: it only names the image.
# Pinned to a release; the tag moves with each release (the maintainers' release checklist).
FROM ghcr.io/linedesk/linedesk/app:v0.2.15
