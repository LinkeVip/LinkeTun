#!/system/bin/sh
DIR=/data/adb/linketun
echo "$(date) watchdog start pid=$$" >> "$DIR/logs/watchdog.log"

CNT=0
rotate_cut() {
  F=$1; MAX=$2
  [ -f "$F" ] || return 0
  SZ=$(stat -c %s "$F" 2>/dev/null)
  [ "${SZ:-0}" -gt "$MAX" ] && : > "$F"
  return 0
}
rotate_keep() {
  F=$1; MAX=$2
  [ -f "$F" ] || return 0
  SZ=$(stat -c %s "$F" 2>/dev/null)
  if [ "${SZ:-0}" -gt "$MAX" ]; then
    tail -c 32768 "$F" > "$F.tmp" 2>/dev/null && mv -f "$F.tmp" "$F"
  fi
  return 0
}

UPN=0
while true; do
  sleep 10
  UPN=$((UPN+1))
  rotate_keep "$DIR/logs/route.log" 1048576
  rotate_keep "$DIR/logs/watchdog.log" 262144
  rotate_cut "$DIR/logs/xray.log" 5242880
  rotate_cut "$DIR/logs/tunnel.log" 2097152
  rotate_cut "$DIR/logs/dnsproxy.log" 1048576
  CNT=$((CNT+1))
  if [ -e "$DIR/run/manual_stop" ]; then
    sh "$DIR/ctl.sh" status >/dev/null 2>&1
    continue
  fi
  # Android may rebuild routing/firewall state. Re-apply only when a key
  # LinkeTun route or fwmark rule is missing, avoiding needless rule churn.
  if [ "$UPN" -ge 1 ]; then
    UPN=0
    if [ -x "$DIR/conf/up.sh" ]; then
      ROUTE_OK=1
      ip route show table 20 2>/dev/null | grep -q '^default' || ROUTE_OK=0
      ip rule show 2>/dev/null | grep -q 'fwmark 0x800000' || ROUTE_OK=0
      CURIF=$(cat "$DIR/run/iface" 2>/dev/null)
      if [ -n "$CURIF" ]; then
        ip rule show 2>/dev/null | grep -q "fwmark 0x800000 lookup $CURIF" || ROUTE_OK=0
      fi
      MODE=$(sed -n '1p' "$DIR/conf/mode" 2>/dev/null)
      APPMODE=$(sed -n '1p' "$DIR/conf/apps.conf" 2>/dev/null)
      # whitelist mode intentionally has no catch-all lookup 20 rule
      if [ "$MODE" = "global" ] || [ "$APPMODE" != "whitelist" ]; then
        ip rule show 2>/dev/null | grep -q 'lookup 20' || ROUTE_OK=0
      fi
      if [ "$ROUTE_OK" -eq 0 ]; then
        echo "$(date) routing rules missing, re-applying" >> "$DIR/logs/watchdog.log"
        sh "$DIR/conf/up.sh" >/dev/null 2>&1
      fi
    fi
  fi
  NATIVE=0
  grep -q '"dns-in"' "$DIR/conf/xray.json" 2>/dev/null && NATIVE=1
  if [ "$NATIVE" = 0 ] && ! pgrep -f '^/data/local/tmp/linketun-dnsproxy -l 127.0.0.1 ' >/dev/null 2>&1; then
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
  NEWIP=$(ip -4 addr show "$NEWIF" 2>/dev/null | awk '/inet /{print $2; exit}')
  CURIF=$(cat "$DIR/run/iface" 2>/dev/null)
  CURIP=$(cat "$DIR/run/ifip" 2>/dev/null)
  if [ -n "$NEWIF" ] && { [ "$NEWIF" != "$CURIF" ] || { [ -n "$NEWIP" ] && [ "$NEWIP" != "$CURIP" ]; }; }; then
    sh "$DIR/ctl.sh" restart >/dev/null 2>&1
  elif ! sh "$DIR/ctl.sh" status | grep -q running; then
    sh "$DIR/ctl.sh" start >/dev/null 2>&1
  fi
  # end-to-end probe every ~40s
  if [ "$CNT" -ge 4 ]; then
    CNT=0
    if ! pgrep -f 'run/[.]speed_.*[.]sh' >/dev/null 2>&1; then
      CODE=$(/system/bin/curl -x socks5h://127.0.0.1:1080 -sS -m 4 -o /dev/null -w '%{http_code}' http://1.1.1.1 2>/dev/null)
      if [ -n "$CODE" ] && [ "$CODE" != "000" ]; then
        echo 0 > "$DIR/run/socks_fail"
        echo 0 > "$DIR/run/socks_strikes"
      else
        F=$(cat "$DIR/run/socks_fail" 2>/dev/null)
        F=$(( ${F:-0} + 1 ))
        echo "$F" > "$DIR/run/socks_fail"
        NOW=$(date +%s)
        COOL=$(cat "$DIR/run/socks_cooldown" 2>/dev/null)
        if [ "$F" -ge 2 ] && [ "$NOW" -ge "${COOL:-0}" ]; then
          if sh "$DIR/ctl.sh" status | grep -q running; then
            S=$(cat "$DIR/run/socks_strikes" 2>/dev/null)
            S=$(( ${S:-0} + 1 ))
            [ "$S" -gt 5 ] && S=5
            D=300; I=1
            while [ "$I" -lt "$S" ]; do D=$((D*2)); I=$((I+1)); done
            echo "$(date) probe failed code=$CODE, restart #$S cooldown=${D}s" >> "$DIR/logs/watchdog.log"
            sh "$DIR/ctl.sh" restart >/dev/null 2>&1
            echo $((NOW+D)) > "$DIR/run/socks_cooldown"
            echo "$S" > "$DIR/run/socks_strikes"
            echo 0 > "$DIR/run/socks_fail"
          fi
        fi
      fi
    fi
  fi
done
