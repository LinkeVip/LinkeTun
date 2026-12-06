#!/system/bin/sh
# LinkeTun BPF DNS redirect control (up/down)
# Self-contained: programs and maps are embedded in bin/bpfctl, so no
# bpftool/libbpf is required on the device.
# Programs attach at the root cgroup: this kernel hoists sock_addr attach to
# root, and the root slot is what every app/netd socket inherits.
DIR=/data/adb/linketun
CG=/sys/fs/cgroup

up() {
  [ -x "$DIR/bin/bpfctl" ] || return 1
  if "$DIR/bin/bpfctl" up "$CG"; then
    : > "$DIR/run/bpf.ok"
  else
    rm -f "$DIR/run/bpf.ok"
    return 1
  fi
}

down() {
  [ -x "$DIR/bin/bpfctl" ] || return 1
  "$DIR/bin/bpfctl" down "$CG" 2>/dev/null
  rm -f "$DIR/run/bpf.ok"
}

case "$1" in
  up) up ;;
  down) down ;;
  *) echo "usage: $0 up|down"; exit 2 ;;
esac
