#!/bin/sh
# The app's icons from the brand (brand/linedesk-icon.svg; macOS: the same key on Apple's icon grid, 824 of 1024 px
# with a shadow). Renders with headless Chromium (Playwright's, from apps/web), so strokes look like in a browser.
# Writes build/icon.png (macOS, 1024), build/icon.ico (Windows, 16-256), static/icon.png, static/icon-mac.png (dock) and static/tray.png.
set -eu
cd "$(dirname "$0")/.."
node scripts/render-icons.mjs
convert build/win-256.png build/win-128.png build/win-64.png build/win-48.png build/win-32.png build/win-16.png build/icon.ico
rm -f build/win-*.png
