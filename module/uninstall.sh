#!/system/bin/sh
DIR=/data/adb/linketun
[ -x "$DIR/ctl.sh" ] && sh "$DIR/ctl.sh" stop >/dev/null 2>&1
rm -f /data/local/tmp/linketun-dnsproxy
rm -rf "$DIR"
