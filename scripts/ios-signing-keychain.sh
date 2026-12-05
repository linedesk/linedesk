#!/usr/bin/env bash
# CI only (macOS runner): put the team's one CI "Apple Development" identity into a temporary keychain, so
# `xcodebuild archive -allowProvisioningUpdates` signs with it instead of creating a new certificate on every
# fresh runner (Apple allows only a few per team; at the limit every iOS build fails).
# Needs IOS_DEV_CERT_P12_B64 (the identity as a base64 .p12) and IOS_DEV_CERT_PASSWORD.
set -euo pipefail

: "${IOS_DEV_CERT_P12_B64:?IOS_DEV_CERT_P12_B64 is not set}"
: "${IOS_DEV_CERT_PASSWORD:?IOS_DEV_CERT_PASSWORD is not set}"

dir="${RUNNER_TEMP:-$(mktemp -d)}/signing"
mkdir -p "$dir"
keychain="$dir/ci.keychain-db"
keychain_password="$(openssl rand -hex 24)"
p12="$dir/ci.p12"
trap 'rm -f "$p12"' EXIT

printf '%s' "$IOS_DEV_CERT_P12_B64" | base64 --decode > "$p12"
security create-keychain -p "$keychain_password" "$keychain"
security set-keychain-settings -lut 21600 "$keychain"
security unlock-keychain -p "$keychain_password" "$keychain"
security import "$p12" -k "$keychain" -P "$IOS_DEV_CERT_PASSWORD" -f pkcs12 -T /usr/bin/codesign -T /usr/bin/security
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$keychain_password" "$keychain" >/dev/null
# Keep the existing keychains (the system's intermediate certificates) and put this one first.
# shellcheck disable=SC2046
security list-keychains -d user -s "$keychain" $(security list-keychains -d user | tr -d '"')
security find-identity -v -p codesigning "$keychain"
