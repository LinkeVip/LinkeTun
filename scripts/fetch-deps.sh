#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
XRAY_VERSION="${1:-v26.11.9}"
HEV_VERSION="${2:-2.20.0}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$ROOT/module/bin" "$ROOT/module/geo"

echo "==> Xray $XRAY_VERSION"
curl -fL --retry 3 -o "$TMP/xray.zip" \
  "https://github.com/XTLS/Xray-core/releases/download/${XRAY_VERSION}/Xray-android-arm64-v8a.zip"
unzip -q "$TMP/xray.zip" -d "$TMP/xray"
install -m 755 "$TMP/xray/xray" "$ROOT/module/bin/xray"
install -m 644 "$TMP/xray/geoip.dat" "$ROOT/module/geo/geoip.dat"
install -m 644 "$TMP/xray/geosite.dat" "$ROOT/module/geo/geosite.dat"

echo "==> hev-socks5-tunnel $HEV_VERSION"
curl -fL --retry 3 -o "$ROOT/module/bin/hev-socks5-tunnel" \
  "https://github.com/heiher/hev-socks5-tunnel/releases/download/${HEV_VERSION}/hev-socks5-tunnel-android-arm64-v8a"
chmod 755 "$ROOT/module/bin/hev-socks5-tunnel"

echo "done"
