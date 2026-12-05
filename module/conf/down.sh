#!/system/bin/sh
for p in 1 2 3 4 6 7 8 9 10 11 12 600 601 602 603 604 605 610 611 612 613 614 615 700; do
  while ip rule del pref $p 2>/dev/null; do :; done
  while ip -6 rule del pref $p 2>/dev/null; do :; done
done
iptables -w 5 -t mangle -D OUTPUT -m owner --uid-owner 0 -j MARK --set-mark 0x800000 2>/dev/null
iptables -w 5 -t nat -D OUTPUT -m mark --mark 0x800000 -p udp --dport 53 -j RETURN 2>/dev/null
iptables -w 5 -t nat -D OUTPUT -m mark --mark 0x800000 -p tcp --dport 53 -j RETURN 2>/dev/null
iptables -w 5 -t nat -D OUTPUT -p udp --dport 53 -j DNAT --to-destination 127.0.0.1:5353 2>/dev/null
iptables -w 5 -t nat -D OUTPUT -p tcp --dport 53 -j DNAT --to-destination 127.0.0.1:5353 2>/dev/null
iptables -w 5 -t nat -D OUTPUT -d 127.0.0.0/8 -p udp --dport 53 -j RETURN 2>/dev/null
iptables -w 5 -t nat -D OUTPUT -d 127.0.0.0/8 -p tcp --dport 53 -j RETURN 2>/dev/null
ip rule del lookup 20 pref 20 2>/dev/null
ip -6 rule del lookup 20 pref 20 2>/dev/null
LAN=$(ip route show table main 2>/dev/null | awk '$1 ~ /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+\/[0-9]+$/ && $0 ~ /dev (wlan|eth|rmnet)/ {print $1; exit}')
[ -n "$LAN" ] && ip rule del to "$LAN" lookup main pref 5 2>/dev/null
ip route flush table 20 2>/dev/null
ip -6 route flush table 20 2>/dev/null
