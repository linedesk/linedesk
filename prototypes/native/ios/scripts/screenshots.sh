#!/usr/bin/env bash
# Builds the design prototype for the iOS Simulator, boots an iPhone 17 Pro (the newest iOS runtime) and takes one
# screenshot per design version and screen, plus the inbox in dark mode. Needs macOS with Xcode and XcodeGen.
# Usage: scripts/screenshots.sh [output folder] (default: ./screenshots)
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
out="${1:-$here/screenshots}"
mkdir -p "$out"
cd "$here"

xcodegen generate

runtime=$(xcrun simctl list runtimes -j | python3 -c '
import json, sys
rs = [r for r in json.load(sys.stdin)["runtimes"] if r.get("isAvailable") and r["name"].startswith("iOS")]
rs.sort(key=lambda r: [int(p) for p in r["version"].split(".")])
print(rs[-1]["identifier"])')
devtype=$(xcrun simctl list devicetypes -j | python3 -c '
import json, sys
names = {d["name"]: d["identifier"] for d in json.load(sys.stdin)["devicetypes"]}
print(names.get("iPhone 17 Pro") or [v for k, v in sorted(names.items()) if k.startswith("iPhone") and k.endswith(" Pro")][-1])')
echo "Runtime: $runtime, device: $devtype"
udid=$(xcrun simctl create "Linedesk designs" "$devtype" "$runtime")
trap 'xcrun simctl shutdown "$udid" >/dev/null 2>&1 || true; xcrun simctl delete "$udid" >/dev/null 2>&1 || true' EXIT
xcrun simctl boot "$udid"
xcrun simctl bootstatus "$udid" -b >/dev/null

set -o pipefail
xcodebuild -project LinedeskDesigns.xcodeproj -scheme LinedeskDesigns -configuration Debug \
  -destination "id=$udid" -derivedDataPath "$here/build" build 2>&1 | grep -E 'error|warning: .*deprecated|BUILD' || true
app="$here/build/Build/Products/Debug-iphonesimulator/LinedeskDesigns.app"
[ -d "$app" ] || { echo "Build failed" >&2; exit 1; }
xcrun simctl install "$udid" "$app"

xcrun simctl status_bar "$udid" override --time "9:41" --dataNetwork wifi --wifiMode active --wifiBars 3 \
  --cellularMode active --cellularBars 4 --operatorName "" --batteryState charged --batteryLevel 100

bundle=ai.linedesk.designs
wait=6
shoot() { # <variant> <screen> <light|dark> <file name>
  xcrun simctl ui "$udid" appearance "$3"
  xcrun simctl terminate "$udid" "$bundle" >/dev/null 2>&1 || true
  xcrun simctl launch "$udid" "$bundle" -variant "$1" -screen "$2" >/dev/null
  sleep "$wait"
  wait=3
  xcrun simctl io "$udid" screenshot --type=png "$out/$4.png" >/dev/null
  echo "  $4.png"
}

for v in A B C D; do
  for s in inbox call contacts settings; do
    shoot "$v" "$s" light "$v-$s"
  done
  shoot "$v" inbox dark "$v-inbox-dark"
done
