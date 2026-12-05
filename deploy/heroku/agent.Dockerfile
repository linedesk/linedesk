# Heroku (heroku.yml): the worker process is the voice agent image published on each release. It reaches the API over
# the app's public https:// address (LINEDESK_API_URL, AGENT_PUBLIC_ENTRY=on). Always the same release tag as app.Dockerfile;
# the tag moves with each release.
FROM ghcr.io/linedesk/linedesk/agent:v0.2.15
