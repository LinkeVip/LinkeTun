#!/system/bin/sh
MODDIR="${0%/*}"
DIR=/data/adb/linketun
sleep 20
sh "$DIR/ctl.sh" start

# keep routes/status in sync, restart core on interface change,
# and recover dnsproxy if it died
(
  while true; do
    sleep 10
    if [ -e "$DIR/run/manual_stop" ]; then
      sh "$DIR/ctl.sh" status >/dev/null 2>&1
      continue
    fi
    [ -x "$DIR/conf/up.sh" ] && sh "$DIR/conf/up.sh" >/dev/null 2>&1
    if ! ps -A -o ARGS 2>/dev/null | grep -q '[l]inketun-dnsproxy'; then
      F=$(cat "$DIR/run/dns_fail" 2>/dev/null)
      F=$(( ${F:-0} + 1 ))
      echo "$F" > "$DIR/run/dns_fail"
      if [ "$F" -ge 2 ]; then
        sh "$DIR/ctl.sh" dns-restart >/dev/null 2>&1
        echo 0 > "$DIR/run/dns_fail"
      fi
    else
      echo 0 > "$DIR/run/dns_fail"
    fi
    NEWIF=$(sh "$DIR/ctl.sh" iface 2>/dev/null)
    CURIF=$(cat "$DIR/run/iface" 2>/dev/null)
    if [ -n "$NEWIF" ] && [ "$NEWIF" != "$CURIF" ]; then
      sh "$DIR/ctl.sh" restart >/dev/null 2>&1
    elif ! sh "$DIR/ctl.sh" status | grep -q running; then
      sh "$DIR/ctl.sh" start >/dev/null 2>&1
    fi
  done
) &
