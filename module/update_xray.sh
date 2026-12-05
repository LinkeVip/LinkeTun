#!/system/bin/sh
# Online Xray-core updater for LinkeTun 2.1
DIR=/data/adb/linketun
LOG=$DIR/logs/update.log
API="https://gh-proxy.com/https://api.github.com/repos/XTLS/Xray-core/releases/latest"
mkdir -p "$DIR/logs" "$DIR/bin"
: > "$LOG"
exec >> "$LOG" 2>&1
echo "checking Xray latest..."
curl -sS -m 30 -o /data/local/tmp/xray_rel.json "$API" || { echo "failed: api"; exit 1; }
TAG=$(sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' /data/local/tmp/xray_rel.json | head -1)
URL=$(grep -o 'https://[^"]*Xray-android-arm64-v8a.zip' /data/local/tmp/xray_rel.json | head -1)
if [ -z "$TAG" ] || [ -z "$URL" ]; then echo "failed: parse release"; exit 1; fi
CUR=$(cat "$DIR/.version" 2>/dev/null)
echo "latest: $TAG installed: $CUR"
if [ "$TAG" = "v$CUR" ] || [ "$TAG" = "$CUR" ]; then echo "already latest"; exit 0; fi
echo "downloading $URL"
curl -L --max-time 900 -o /data/local/tmp/xray.zip "https://gh-proxy.com/$URL" || { echo "failed: download"; exit 1; }
SIZE=$(wc -c < /data/local/tmp/xray.zip 2>/dev/null)
echo "downloaded: $SIZE bytes"
if [ "${SIZE:-0}" -lt 5000000 ]; then echo "failed: file too small"; exit 1; fi
unzip -p /data/local/tmp/xray.zip xray > "$DIR/bin/xray.new" || { echo "failed: unzip"; exit 1; }
chmod 755 "$DIR/bin/xray.new"
if ! "$DIR/bin/xray.new" version >/dev/null 2>&1; then echo "failed: binary test"; rm -f "$DIR/bin/xray.new"; exit 1; fi
mv -f "$DIR/bin/xray.new" "$DIR/bin/xray"
echo "${TAG#v}" > "$DIR/.version"
sh "$DIR/ctl.sh" restart
"$DIR/bin/xray" version | head -1
rm -f /data/local/tmp/xray.zip /data/local/tmp/xray_rel.json
echo "updated to $TAG"
