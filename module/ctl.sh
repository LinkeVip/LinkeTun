#!/system/bin/sh
# LinkeTun runtime control (Xray + hev-socks5-tunnel)
DIR=/data/adb/linketun
BIN=$DIR/bin
CFG=$DIR/conf
export XRAY_LOCATION_ASSET=$DIR/geo
RUN=$DIR/run
LOG=$DIR/logs
LOCK=$RUN/lock

set_desc() {
  PROPFILE=/data/adb/modules/LinkeTun/module.prop
  BASE="LinkeTun 是基于 Xray-core 与 hev-socks5-tunnel 的 Root 级 TUN 代理模块，内置 WebUI，支持订阅、节点分组、分应用代理、IPv6 绕过与内核更新。"
  KSUD=/data/adb/ksu/bin/ksud
  if [ -x "$KSUD" ]; then
    printf "[状态: %s]\n%s\n" "$1" "$BASE" | KSU_MODULE=LinkeTun "$KSUD" module config set override.description --stdin 2>/dev/null
  fi
  [ -f "$PROPFILE" ] || return 0
  sed -i "s|^description=.*|description=$BASE [状态: $1]|" "$PROPFILE" 2>/dev/null
}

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

iface_valid() {
  T=$1
  [ -n "$T" ] || return 1
  L=$(ip link show "$T" 2>/dev/null | head -1)
  [ -n "$L" ] || return 1
  echo "$L" | grep -q "NO-CARRIER" && return 1
  echo "$L" | grep -q "state DOWN" && return 1
  ip -4 addr show "$T" 2>/dev/null | grep -q "inet " || return 1
  ip route show table all 2>/dev/null | awk -v d="$T" '/^default/ {for(i=1;i<=NF;i++) if($i=="dev" && $(i+1)==d) f=1} END{exit !f}'
}

detect_iface() {
  # 1) known names
  for T in wlan0 rmnet_data0 rmnet_data1 rmnet_data2 rmnet_data3 rmnet_data4 rmnet_data5 rmnet_data6; do
    iface_valid "$T" && { echo "$T"; return 0; }
  done
  # 2) dynamic discovery from default routes (ccmni*/eth0/rmnet0/...)
  for T in $(ip route show table all 2>/dev/null | awk '/^default/ {for(i=1;i<=NF;i++) if($i=="dev") print $(i+1)}' | sort -u); do
    case "$T" in
      lo|tun*|dummy*|p2p*|v4-*|clat*) continue ;;
    esac
    iface_valid "$T" && { echo "$T"; return 0; }
  done
  # 3) previous iface if still sane
  if [ -s "$RUN/iface" ]; then
    OLD=$(cat "$RUN/iface")
    L=$(ip link show "$OLD" 2>/dev/null | head -1)
    if [ -n "$L" ] && ! echo "$L" | grep -q "state DOWN"; then
      echo "$OLD"; return 0
    fi
  fi
  echo "wlan0"
}

refresh_dnspin() {
  F=$RUN/dnspin
  [ -f "$F" ] || return 0
  H=$(awk 'NR==1{print $1}' "$F")
  OLD=$(awk 'NR==1{print $2}' "$F")
  [ -n "$H" ] && [ -n "$OLD" ] || return 0
  IP=$(ping -c 1 -W 2 "$H" 2>/dev/null | sed -n 's/.*(\([0-9][0-9.]*\)).*/\1/p' | head -1)
  [ -n "$IP" ] || return 0
  if [ "$IP" != "$OLD" ]; then
    sed -i "s/\"$H\": *\"$OLD\"/\"$H\": \"$IP\"/" "$CFG/xray.json" 2>/dev/null
    echo "$H $IP" > "$F"
  fi
}

apply_iface() {
  I=$(detect_iface)
  sed -i "s/\"interface\": *\"[^\"]*\"/\"interface\": \"$I\"/g" "$CFG/xray.json" 2>/dev/null
  echo "$I" > "$RUN/iface"
  ip -4 addr show "$I" 2>/dev/null | awk '/inet /{print $2; exit}' > "$RUN/ifip"
}

acquire() {
  N=0
  until mkdir "$LOCK" 2>/dev/null; do
    N=$((N+1))
    [ "$N" -gt 100 ] && rm -rf "$LOCK"
    sleep 0.3
  done
}
release() { rmdir "$LOCK" 2>/dev/null; }
trap 'release' EXIT INT TERM

is_alive() {
  [ -f "$1" ] || return 1
  P=$(cat "$1" 2>/dev/null)
  [ -n "$P" ] || return 1
  kill -0 "$P" 2>/dev/null || return 1
  case "$1" in
    *xray.pid) tr '\0' ' ' < "/proc/$P/cmdline" 2>/dev/null | grep -q "xray run" || return 1 ;;
    *tun.pid)  tr '\0' ' ' < "/proc/$P/cmdline" 2>/dev/null | grep -q "hev-socks5-tunnel" || return 1 ;;
  esac
  return 0
}

clean_pid() { [ -f "$1" ] && { is_alive "$1" || rm -f "$1"; }; return 0; }

pids_hev() { pgrep -f 'hev-socks5-tunnel' 2>/dev/null; }
pids_xray() { pgrep -f 'xray run -c' 2>/dev/null; }

start_dns() {
  TMP=/data/local/tmp/linketun-dnsproxy
  rm -f "$RUN/dnsproxy.ok"
  if grep -q '"dns-in"' "$CFG/xray.json" 2>/dev/null; then
    # native DNS: Xray answers on 127.0.0.1:5353 (dokodemo -> dns-out)
    touch "$RUN/dnsproxy.ok"
    [ -x "$CFG/bpfctl.sh" ] && sh "$CFG/bpfctl.sh" up >>"$LOG/dnsproxy.log" 2>&1
    return 0
  fi
  [ -f "$BIN/dnsproxy" ] || return 0
  [ -x "$CFG/bpfctl.sh" ] && sh "$CFG/bpfctl.sh" down >/dev/null 2>&1
  for P in $(pgrep -f 'linketun-dnsproxy' 2>/dev/null); do kill "$P" 2>/dev/null; done
  N=0
  while [ "$N" -lt 10 ]; do
    pgrep -f 'linketun-dnsproxy' >/dev/null 2>&1 || break
    sleep 0.2
    N=$((N+1))
  done
  for P in $(pgrep -f 'linketun-dnsproxy' 2>/dev/null); do kill -9 "$P" 2>/dev/null; done
  cp -f "$BIN/dnsproxy" "$TMP" 2>/dev/null || return 0
  chmod 755 "$TMP" 2>/dev/null
  : > "$LOG/dnsproxy.log"
  : > "$LOG/dnsproxy6.log"
  # Keep DNS cache in memory only; every daemon restart drops stale answers.
  nohup setsid su 2000 -c "$TMP -l 127.0.0.1 -p 5353 -u https://1.1.1.1/dns-query -u https://8.8.8.8/dns-query --upstream-mode=parallel --insecure --cache" >>"$LOG/dnsproxy.log" 2>&1 &
  nohup setsid su 2000 -c "$TMP -l ::1 -p 5353 -u https://1.1.1.1/dns-query -u https://8.8.8.8/dns-query --upstream-mode=parallel --insecure --cache" >>"$LOG/dnsproxy6.log" 2>&1 &
  sleep 2
  for pat in '/data/local/tmp/linketun-dnsproxy -l 127.0.0.1 ' '/data/local/tmp/linketun-dnsproxy -l ::1 '; do
    N=0
    while [ "$N" -lt 10 ]; do
      C=$(pgrep -f "^$pat" 2>/dev/null | wc -l)
      [ "$C" -le 1 ] && break
      for P in $(pgrep -f "^$pat" 2>/dev/null | tail -n +2); do kill -9 "$P" 2>/dev/null; done
      sleep 0.2
      N=$((N+1))
    done
  done
  N=0
  while [ "$N" -lt 20 ]; do
    if pgrep -f '^/data/local/tmp/linketun-dnsproxy -l 127.0.0.1 ' >/dev/null 2>&1; then
      touch "$RUN/dnsproxy.ok"
      I=0
      while [ "$I" -lt 3 ]; do
        [ -x "$CFG/bpfctl.sh" ] && sh "$CFG/bpfctl.sh" up >>"$LOG/dnsproxy.log" 2>&1
        /system/bin/bpftool cgroup tree /sys/fs/cgroup 2>/dev/null | grep -q 'lt_connect4' && break
        sleep 1
        I=$((I+1))
      done
      break
    fi
    sleep 0.5
    N=$((N+1))
  done
}


stop_dns() {
  [ -x "$CFG/bpfctl.sh" ] && sh "$CFG/bpfctl.sh" down >/dev/null 2>&1
  for P in $(pgrep -f 'linketun-dnsproxy' 2>/dev/null); do kill "$P" 2>/dev/null; done
  sleep 0.5
  for P in $(pgrep -f 'linketun-dnsproxy' 2>/dev/null); do kill -9 "$P" 2>/dev/null; done
  rm -f "$RUN/dnsproxy.ok" /data/local/tmp/linketun-dnsproxy
}

health() {
  is_alive "$RUN/xray.pid" || return 1
  is_alive "$RUN/tun.pid" || return 1
  ip link show tun0 >/dev/null 2>&1 || return 1
  ip route show table 20 2>/dev/null | grep -q '^default' || return 1
  return 0
}

do_start() {
  mkdir -p "$BIN" "$CFG" "$RUN" "$LOG"
  rm -f "$RUN/manual_stop"
  if [ "$(sed -n '1p' "$CFG/mode" 2>/dev/null)" = "direct" ]; then
    # One-time migration: legacy direct mode now means stopping the kernel.
    touch "$RUN/manual_stop"
    do_stop >/dev/null 2>&1
    echo "legacy direct mode migrated; kernel stopped"
    return 0
  fi
  chmod 600 "$DIR/state.json" 2>/dev/null
  clean_pid "$RUN/xray.pid"; clean_pid "$RUN/tun.pid"
  if is_alive "$RUN/xray.pid"; then
    if is_alive "$RUN/tun.pid" && ip link show tun0 >/dev/null 2>&1; then
      echo "already running"; return 0
    fi
    do_stop >/dev/null 2>&1
  fi
  [ -f "$CFG/xray.json" ] || { echo "no xray config"; return 1; }
  [ -f "$CFG/tunnel.yml" ] || { echo "no tunnel config"; return 1; }
  rotate_cut "$LOG/xray.log" 5242880
  rotate_cut "$LOG/tunnel.log" 2097152
  [ -x "$CFG/up.sh" ] || chmod 755 "$CFG/up.sh" 2>/dev/null
  [ -x "$CFG/down.sh" ] || chmod 755 "$CFG/down.sh" 2>/dev/null
  apply_iface
  refresh_dnspin
  /system/bin/iptables -w 5 -t mangle -D OUTPUT -m owner --uid-owner 0 -j MARK --set-mark 438 2>/dev/null
  /system/bin/iptables -w 5 -t mangle -C OUTPUT -m owner --uid-owner 0 -j MARK --set-mark 0x800000 2>/dev/null || /system/bin/iptables -w 5 -t mangle -A OUTPUT -m owner --uid-owner 0 -j MARK --set-mark 0x800000 2>/dev/null

  setsid "$BIN/xray" run -c "$CFG/xray.json" >>"$LOG/xray.log" 2>&1 < /dev/null &
  echo $! > "$RUN/xray.pid"
  sleep 1
  start_dns

  rm -f "$RUN/tun.pid"
  for P in $(pids_hev); do kill -9 "$P" 2>/dev/null; done
  sleep 0.2
  setsid "$BIN/hev-socks5-tunnel" "$CFG/tunnel.yml" >>"$LOG/tunnel.log" 2>&1 < /dev/null &
  sleep 1
  N=0
  while [ "$N" -lt 15 ]; do
    if is_alive "$RUN/tun.pid"; then break; fi
    P=$(pids_hev | head -1)
    [ -n "$P" ] && echo "$P" > "$RUN/tun.pid"
    sleep 0.2
    N=$((N+1))
  done
  [ -x "$CFG/up.sh" ] && sh "$CFG/up.sh" >/dev/null 2>&1
  sleep 0.5
  N=0
  while [ $N -lt 10 ]; do
    C=$(pids_hev | wc -l)
    [ "$C" -le 1 ] && break
    for P in $(pids_hev | tail -n +2); do kill -9 "$P" 2>/dev/null; done
    sleep 0.2
    N=$((N+1))
  done

  N=0
  while [ "$N" -lt 10 ]; do
    health && break
    sleep 0.3
    N=$((N+1))
  done
  if ! health; then
    echo "health failed"
    do_stop >/dev/null 2>&1
    return 1
  fi
  set_desc "内核运行中"
  echo "started"
  return 0
}

do_stop() {
  for f in "$RUN/tun.pid" "$RUN/xray.pid"; do
    [ -f "$f" ] || continue
    P=$(cat "$f" 2>/dev/null)
    [ -n "$P" ] && kill -TERM "$P" 2>/dev/null
    rm -f "$f"
  done
  for P in $(pids_hev); do kill -TERM "$P" 2>/dev/null; done
  for P in $(pids_xray); do kill -TERM "$P" 2>/dev/null; done
  for P in $(pgrep -f 'linketun-dnsproxy' 2>/dev/null); do kill -TERM "$P" 2>/dev/null; done

  N=0
  while [ "$N" -lt 15 ]; do
    A=$(pids_hev); B=$(pids_xray)
    [ -z "$A" ] && [ -z "$B" ] && break
    sleep 0.2
    N=$((N+1))
  done
  for P in $(pids_hev); do kill -9 "$P" 2>/dev/null; done
  for P in $(pids_xray); do kill -9 "$P" 2>/dev/null; done
  for P in $(pgrep -f 'linketun-dnsproxy' 2>/dev/null); do kill -9 "$P" 2>/dev/null; done

  stop_dns
  [ -x "$CFG/down.sh" ] && "$CFG/down.sh" >/dev/null 2>&1
  /system/bin/iptables -w 5 -t mangle -D OUTPUT -m owner --uid-owner 0 -j MARK --set-mark 0x800000 2>/dev/null
  ip link set tun0 down 2>/dev/null
  ip link del tun0 2>/dev/null
  set_desc "内核已停止"
  echo "stopped"
}

start() {
  acquire
  if [ -e "$RUN/manual_stop" ]; then echo "manually stopped"; release; return 3; fi
  do_start
  R=$?
  release
  return $R
}
resume() { acquire; rm -f "$RUN/manual_stop"; do_start; R=$?; release; return $R; }
stop() { acquire; touch "$RUN/manual_stop"; do_stop; release; }
restart() {
  acquire
  do_stop
  sleep 0.5
  do_start
  R=$?
  if [ $R -ne 0 ]; then
    do_start
    R=$?
  fi
  health || R=1
  release
  return $R
}

status() {
  if is_alive "$RUN/xray.pid" && is_alive "$RUN/tun.pid" && ip link show tun0 >/dev/null 2>&1; then
    set_desc "内核运行中"; echo "running"
  elif is_alive "$RUN/xray.pid"; then
    set_desc "内核异常"; echo "broken"
  else
    set_desc "内核已停止"; echo "stopped"
  fi
}

restart_dns() {
  stop_dns
  sleep 0.3
  start_dns
  [ -x "$CFG/up.sh" ] && sh "$CFG/up.sh" >/dev/null 2>&1
}

case "$1" in
  start) start ;;
  resume) resume ;;
  stop) stop ;;
  restart) restart ;;
  status) status ;;
  iface) detect_iface ;;
  dns-restart) acquire; restart_dns; release ;;
  *) echo "usage: $0 start|stop|restart|status|iface|dns-restart" ;;
esac
