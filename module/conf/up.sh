#!/system/bin/sh
DIR=/data/adb/linketun
LOG=$DIR/logs/route.log
exec >>"$LOG" 2>&1
echo "up $(date)"
# clean previous rules
ip rule del pref 1 2>/dev/null; ip rule del pref 2 2>/dev/null; ip rule del pref 3 2>/dev/null; ip rule del pref 4 2>/dev/null
ip rule del pref 600 2>/dev/null; ip rule del pref 601 2>/dev/null; ip rule del pref 602 2>/dev/null; ip rule del pref 603 2>/dev/null; ip rule del pref 604 2>/dev/null; ip rule del pref 605 2>/dev/null
ip rule del pref 700 2>/dev/null; ip -6 rule del pref 700 2>/dev/null
ip rule del pref 20 2>/dev/null; ip -6 rule del pref 20 2>/dev/null
while ip rule del pref 6 2>/dev/null; do :; done
while ip -6 rule del pref 6 2>/dev/null; do :; done
# Android uses per-network tables; main has no default route.
# Add wlan0 first, then cellular tables. If a table has no route yet,
# policy lookup falls through to the next rule and starts working when
# the interface gets its default route.
# remove every stale fwmark rule (old ifaces/orders), then re-add below
while ip rule del fwmark 0x800000 2>/dev/null; do :; done
ip rule del pref 7 2>/dev/null; ip rule del pref 8 2>/dev/null; ip rule del pref 9 2>/dev/null
ip rule del pref 10 2>/dev/null; ip rule del pref 11 2>/dev/null; ip rule del pref 12 2>/dev/null
iptables -w 5 -t mangle -D OUTPUT -m owner --uid-owner 0 -j MARK --set-mark 438 2>/dev/null
iptables -w 5 -t mangle -D OUTPUT -m owner --uid-owner 0 -j MARK --set-mark 0x800000 2>/dev/null
iptables -w 5 -t mangle -A OUTPUT -m owner --uid-owner 0 -j MARK --set-mark 0x800000 2>/dev/null
IFLIST=""
for d in /sys/class/net/*; do
  T=${d##*/}
  case "$T" in
    lo|tun*|dummy*|p2p*|v4-*|clat*) continue ;;
  esac
  L=$(ip link show "$T" 2>/dev/null | head -1)
  [ -n "$L" ] || continue
  echo "$L" | grep -q "NO-CARRIER" && continue
  echo "$L" | grep -q "state DOWN" && continue
  IFLIST="$IFLIST $T"
done
CUR=$(cat "$DIR/run/iface" 2>/dev/null)
P=600
if [ -n "$CUR" ]; then
  ip rule add fwmark 0x800000 lookup "$CUR" pref $P 2>/dev/null
  P=$((P+1))
fi
for T in $IFLIST; do
  [ "$T" = "$CUR" ] && continue
  ip rule add fwmark 0x800000 lookup "$T" pref $P 2>/dev/null
  P=$((P+1))
done
# keep LAN / adb reachable
LAN=$(ip route show table main 2>/dev/null | awk '$1 ~ /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+\/[0-9]+$/ && $0 ~ /dev (wlan|eth|rmnet)/ {print $1; exit}')
if [ -n "$LAN" ]; then
  while ip rule del pref 5 2>/dev/null; do :; done
  ip rule add to "$LAN" lookup main pref 5
fi
ROUTE_MODE=$(sed -n '1p' "$DIR/conf/mode" 2>/dev/null)
[ -z "$ROUTE_MODE" ] && ROUTE_MODE=rule
APP_MODE=$(sed -n '1p' "$DIR/conf/apps.conf" 2>/dev/null)
[ -z "$APP_MODE" ] && APP_MODE=blacklist
# global ignores per-app rules; rule mode applies black/whitelist
if [ "$ROUTE_MODE" = "global" ]; then
  ip route replace default dev tun0 table 20 2>/dev/null
  ip rule del lookup 20 pref 700 2>/dev/null
  ip rule add lookup 20 pref 700
elif [ "$APP_MODE" = "whitelist" ]; then
  ip route replace default dev tun0 table 20 2>/dev/null
  sed -n '2,$p' "$DIR/conf/apps.conf" 2>/dev/null | while read -r U; do
    case "$U" in ''|*[!0-9]*) continue ;; esac
    ip rule add uidrange "$U-$U" lookup 20 pref 6 2>/dev/null
  done
else
  ip route replace default dev tun0 table 20 2>/dev/null
  ip rule del lookup 20 pref 700 2>/dev/null
  ip rule add lookup 20 pref 700
  sed -n '2,$p' "$DIR/conf/apps.conf" 2>/dev/null | while read -r U; do
    case "$U" in ''|*[!0-9]*) continue ;; esac
    for T in $IFLIST; do
      ip rule add uidrange "$U-$U" lookup "$T" pref 6 2>/dev/null
    done
    iptables -w 5 -t nat -I OUTPUT 1 -m owner --uid-owner "$U" -p udp --dport 53 -j RETURN 2>/dev/null
    iptables -w 5 -t nat -I OUTPUT 1 -m owner --uid-owner "$U" -p tcp --dport 53 -j RETURN 2>/dev/null
  done
fi
# Redirect app DNS to dnsproxy (5353); exempt Xray's marked outbound.
if [ -f "$DIR/run/dnsproxy.ok" ]; then
  sysctl -w net.ipv4.conf.all.route_localnet=1 >/dev/null 2>&1
  sysctl -w net.ipv4.conf.wlan0.route_localnet=1 >/dev/null 2>&1
  iptables -w 5 -t nat -D OUTPUT -m mark --mark 0x800000 -p udp --dport 53 -j RETURN 2>/dev/null
  iptables -w 5 -t nat -I OUTPUT 1 -m mark --mark 0x800000 -p udp --dport 53 -j RETURN 2>/dev/null
  iptables -w 5 -t nat -D OUTPUT -m mark --mark 0x800000 -p tcp --dport 53 -j RETURN 2>/dev/null
  iptables -w 5 -t nat -I OUTPUT 1 -m mark --mark 0x800000 -p tcp --dport 53 -j RETURN 2>/dev/null
  iptables -w 5 -t nat -D OUTPUT -d 127.0.0.0/8 -p udp --dport 53 -j RETURN 2>/dev/null
  iptables -w 5 -t nat -A OUTPUT -d 127.0.0.0/8 -p udp --dport 53 -j RETURN
  iptables -w 5 -t nat -D OUTPUT -d 127.0.0.0/8 -p tcp --dport 53 -j RETURN 2>/dev/null
  iptables -w 5 -t nat -A OUTPUT -d 127.0.0.0/8 -p tcp --dport 53 -j RETURN
  iptables -w 5 -t nat -D OUTPUT -p udp --dport 53 -j DNAT --to-destination 127.0.0.1:5353 2>/dev/null
  iptables -w 5 -t nat -A OUTPUT -p udp --dport 53 -j DNAT --to-destination 127.0.0.1:5353
  iptables -w 5 -t nat -D OUTPUT -p tcp --dport 53 -j DNAT --to-destination 127.0.0.1:5353 2>/dev/null
  iptables -w 5 -t nat -A OUTPUT -p tcp --dport 53 -j DNAT --to-destination 127.0.0.1:5353
fi
if [ "$(cat "$DIR/conf/ipv6_bypass" 2>/dev/null)" != "1" ]; then
  ip -6 route replace default dev tun0 table 20 2>/dev/null
  ip -6 rule del lookup 20 pref 700 2>/dev/null
  ip -6 rule add lookup 20 pref 700
fi
sysctl -w net.ipv4.conf.all.rp_filter=0 >/dev/null 2>&1
sysctl -w net.ipv4.conf.tun0.rp_filter=0 >/dev/null 2>&1
echo "up done"
