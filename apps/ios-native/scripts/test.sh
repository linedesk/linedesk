#!/usr/bin/env bash
# Builds the native iPhone app, runs its unit tests and the UI test against the demo server inside the app, and keeps
# the UI test's screenshots (inbox, call, contacts, settings) in the output folder. Needs macOS with Xcode and
# XcodeGen. Usage: scripts/test.sh [output folder] (default: ./build/screenshots)
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
out="${1:-$here/build/screenshots}"
mkdir -p "$out"
cd "$here"

python3 scripts/check-strings.py
xcodegen generate

# The newest simulator this Xcode supports: a newer runtime on the image (for a newer Xcode) crashes CoreSimulator.
sdk=$(xcrun --sdk iphonesimulator --show-sdk-version)
runtime=$(xcrun simctl list runtimes -j | SDK="$sdk" python3 -c '
import json, os, sys
v = lambda s: [int(p) for p in s.split(".")]
rs = [r for r in json.load(sys.stdin)["runtimes"] if r.get("isAvailable") and r["name"].startswith("iOS") and v(r["version"])[:2] <= v(os.environ["SDK"])[:2]]
rs.sort(key=lambda r: [int(p) for p in r["version"].split(".")])
print(rs[-1]["identifier"])')
devtype=$(xcrun simctl list devicetypes -j | python3 -c '
import json, sys
names = {d["name"]: d["identifier"] for d in json.load(sys.stdin)["devicetypes"]}
print(names.get("iPhone 17 Pro") or [v for k, v in sorted(names.items()) if k.startswith("iPhone") and k.endswith(" Pro")][-1])')
echo "Runtime: $runtime, device: $devtype"
udid=$(xcrun simctl create "Linedesk tests" "$devtype" "$runtime")
trap 'xcrun simctl shutdown "$udid" >/dev/null 2>&1 || true; xcrun simctl delete "$udid" >/dev/null 2>&1 || true' EXIT
xcrun simctl boot "$udid"
xcrun simctl bootstatus "$udid" -b >/dev/null
xcrun simctl status_bar "$udid" override --time "9:41" --dataNetwork wifi --wifiMode active --wifiBars 3 \
  --cellularMode active --cellularBars 4 --operatorName "" --batteryState charged --batteryLevel 100

rm -rf "$here/build/Tests.xcresult"
mkdir -p "$here/build"
set +e
TEST_RUNNER_SCREENSHOT_DIR="$out" xcodebuild test -project Linedesk.xcodeproj -scheme Linedesk -configuration Debug \
  -destination "id=$udid" -derivedDataPath "$here/build/derived" -resultBundlePath "$here/build/Tests.xcresult" \
  CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY=- DEVELOPMENT_TEAM="" > "$here/build/test.log" 2>&1
status=$?
set -e
grep -E '(error:|Test Case .*(passed|failed)|\*\* TEST|failed)' "$here/build/test.log" | grep -v '^$' || true
[ "$status" -eq 0 ] || tail -60 "$here/build/test.log"

# A wide screen: the same build on an iPad, its split-view test and the sign-in.
if [ "$status" -eq 0 ]; then
  padtype=$(xcrun simctl list devicetypes -j | python3 -c '
import json, sys
names = sorted(d["name"] for d in json.load(sys.stdin)["devicetypes"] if d["name"].startswith("iPad Pro") and "13" in d["name"])
print(names[-1] if names else "")')
  if [ -n "$padtype" ]; then
    echo "iPad: $padtype"
    pad=$(xcrun simctl create "Linedesk iPad" "$padtype" "$runtime")
    xcrun simctl boot "$pad"
    xcrun simctl bootstatus "$pad" -b >/dev/null
    xcrun simctl status_bar "$pad" override --time "9:41" --wifiMode active --wifiBars 3 --batteryState charged --batteryLevel 100
    set +e
    TEST_RUNNER_SCREENSHOT_DIR="$out" xcodebuild test-without-building -project Linedesk.xcodeproj -scheme Linedesk \
      -configuration Debug -destination "id=$pad" -derivedDataPath "$here/build/derived" \
      -only-testing:LinedeskUITests/AppUITests/testWideScreen -only-testing:LinedeskUITests/AppUITests/testSignInScreen > "$here/build/test-ipad.log" 2>&1
    status=$?
    set -e
    grep -E '(error:|Test Case .*(passed|failed|skipped)|\*\* TEST)' "$here/build/test-ipad.log" || true
    [ "$status" -eq 0 ] || tail -40 "$here/build/test-ipad.log"
    xcrun simctl shutdown "$pad" >/dev/null 2>&1 || true
    xcrun simctl delete "$pad" >/dev/null 2>&1 || true
  fi
fi

# The screenshots also from the result bundle, when the runner could not write to the folder.
if [ -z "$(ls -A "$out" 2>/dev/null)" ]; then
  xcrun xcresulttool export attachments --path "$here/build/Tests.xcresult" --output-path "$out" >/dev/null 2>&1 || true
fi
ls "$out"
exit "$status"
