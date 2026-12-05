#!/system/bin/sh
MODDIR="${0%/*}"
DIR=/data/adb/linketun
echo "$(date) service start pid=$$" >> "$DIR/logs/watchdog.log"
sleep 20
sh "$DIR/ctl.sh" resume

# supervisor: revive the watchdog if it died
(
  while true; do
    sleep 30
    if ! ps -A -o ARGS 2>/dev/null | grep -q '[l]inketun/watchdog.sh'; then
      echo "$(date) supervisor: watchdog missing, restart" >> "$DIR/logs/watchdog.log"
      nohup setsid sh "$MODDIR/watchdog.sh" >/dev/null 2>&1 &
    fi
  done
) &
