#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(sed -n 's/^version=//p' "$ROOT/module/module.prop" | head -1)"
OUT="$ROOT/dist/LinkeTun-Xray-${VERSION}.zip"
[ -x "$ROOT/module/bin/xray" ] || { echo "run scripts/fetch-deps.sh first"; exit 1; }
[ -x "$ROOT/module/bin/hev-socks5-tunnel" ] || { echo "missing hev binary"; exit 1; }
[ -s "$ROOT/module/geo/geoip.dat" ] || { echo "missing geoip.dat"; exit 1; }
[ -s "$ROOT/module/geo/geosite.dat" ] || { echo "missing geosite.dat"; exit 1; }
mkdir -p "$ROOT/dist"
rm -f "$OUT"
(cd "$ROOT/module" && zip -qr "$OUT" . -x '*.bak' '*.log')
echo "built: $OUT"
