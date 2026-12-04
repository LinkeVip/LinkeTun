#!/system/bin/sh
# Update geoip.dat / geosite.dat used by Xray
DIR=/data/adb/linketun
LOG=$DIR/logs/update_geo.log
TMP=/data/local/tmp/linketun-geo
BASE="https://gh-proxy.com/https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest"
mkdir -p "$DIR/logs" "$DIR/geo" "$TMP"
: > "$LOG"
exec >> "$LOG" 2>&1
echo "updating geo files..."
for F in geoip.dat geosite.dat; do
  echo "downloading $F"
  curl -L -m 600 -o "$TMP/$F" "$BASE/$F" || { echo "failed: download $F"; exit 1; }
  SIZE=$(wc -c < "$TMP/$F" 2>/dev/null)
  echo "$F size: $SIZE"
  if [ "${SIZE:-0}" -lt 100000 ]; then echo "failed: $F too small"; exit 1; fi
done
cp -f "$DIR/geo/geoip.dat" "$DIR/geo/geoip.dat.bak" 2>/dev/null
cp -f "$DIR/geo/geosite.dat" "$DIR/geo/geosite.dat.bak" 2>/dev/null
mv -f "$TMP/geoip.dat" "$DIR/geo/geoip.dat"
mv -f "$TMP/geosite.dat" "$DIR/geo/geosite.dat"
rmdir "$TMP" 2>/dev/null
sh "$DIR/ctl.sh" restart
echo "geo updated"
