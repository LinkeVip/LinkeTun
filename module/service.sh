#!/system/bin/sh
MODDIR="${0%/*}"
DIR=/data/adb/linketun
mkdir -p "$DIR/logs" "$DIR/run"
echo "$(date) service start pid=$$" >> "$DIR/logs/watchdog.log"
N=0
while [ "$N" -lt 24 ]; do
  if [ "$(getprop sys.boot_completed)" = "1" ] && sh "$DIR/ctl.sh" iface 2>/dev/null | grep -q '[[:alnum:]]'; then break; fi
  sleep 5
  N=$((N+1))
done
if [ "$N" -ge 24 ]; then
  echo "$(date) boot wait timeout (120s), resuming anyway" >> "$DIR/logs/watchdog.log"
fi
sh "$DIR/ctl.sh" resume
(
 while true; do
  sleep 30
  if ! pgrep -f "$MODDIR/watchdog.sh" >/dev/null 2>&1; then
   echo "$(date) supervisor: watchdog missing, restart" >> "$DIR/logs/watchdog.log"
   nohup setsid sh "$MODDIR/watchdog.sh" >/dev/null 2>&1 &
  fi
 done
) &
