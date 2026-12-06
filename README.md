<p align="center"><img src="module/icon.png" width="120" alt="LinkeTun"></p>

# LinkeTun (Xray)

LinkeTun 是以 **Xray-core** 为内核、**hev-socks5-tunnel** 创建 TUN 的 Root 模块，不占用 VpnService，内置 WebUI 不再依赖APP管理。

## 更新
- 修复 supervisor 大小写匹配导致重复 watchdog、发热
- up.sh 降为每 30 秒执行
- iptables 全部加 -w 5，避免 xtables 锁冲突
- state.json 权限改为 600
- 卸载时清理运行目录和临时文件
- dnsproxy 存活判断只匹配真实进程
- 探测失败冷却时间指数增长
- 修复：安装脚本没有复制 `dnsproxy`，导致 DoH DNS 代理此前从未生效；现在 `127.0.0.1:5353` DoH 正常启动
- 改进：接口检测跳过 `NO-CARRIER` / `state DOWN` 的网卡，支持 `rmnet_data5/6`，优先复用仍在线的已记录接口
- 改进：记录接口 IP，接口地址变化时同样触发核心重启（不再只看接口名）
- 改进：`dnsproxy` 重启时等待旧进程退出并清理重复进程，避免端口被占
- 改进：设置页显示当前活动接口与 `UP` 状态，打开前先刷新状态

## 状态

已在 OnePlus 15（KernelSU，Android 17）实机验证：

- Xray v26.11.9 启动
- hev-socks5-tunnel 创建 `tun0`
- TUN 流量转发
- Xray SOCKS5 出口
- 订阅添加（Clash YAML）
- WebUI 概览/节点/订阅/规则
- 添加订阅、测速、切换节点时 WebUI 保持响应
- 开机自动启动

## 架构

```text
Xray-core (SOCKS5 127.0.0.1:1080)
      ↑
hev-socks5-tunnel (tun0)
      ↑
ip rule fwmark 438 + 网络表路由

dnsproxy (DoH 127.0.0.1:5353) ← iptables DNAT :53
```

运行时结构：

```text
/data/adb/linketun/
  bin/xray
  bin/hev-socks5-tunnel
  bin/dnsproxy
  geo/geoip.dat
  geo/geosite.dat
  conf/xray.json
  conf/tunnel.yml
  conf/up.sh
  conf/down.sh
  state.json
  logs/
  run/
```
```

## DNS 污染处理（eBPF）

境外域名的 DNS 污染通过 eBPF 在内核层拦截，不占用 VpnService：

```text
cgroup/connect4/6、sendmsg4/6  → 目的端口 53 重定向到 127.0.0.1:5353 / [::1]:5353
cgroup/recvmsg4/6              → 还原回复源地址，兼容 netd 的源校验
dnsproxy（DoH）                → 只处理被重定向的查询
```

- 6 个 BPF 程序与 2 个 map 全部内嵌在 `bin/bpfctl`，**不依赖 bpftool / libbpf**
- 开机随模块自动挂载，`ctl stop` 自动卸载，`ctl resume` 重新挂载
- 需要内核开启 `CONFIG_BPF_SYSCALL` 与 `CONFIG_CGROUP_BPF`（GKI 5.10+ 基本都有）
- 内核不支持时自动跳过，只是 DNS 回落为系统 DNS，代理功能不受影响
- 本机内核会把 sock_addr 挂载上提到根 cgroup，并替换 netd 原有的 connect/sendmsg/recvmsg 钩子，**重启后 netd 会重新加载恢复**
- 开机早期已缓存的污染结果会在 TTL 过期后自动重新查询，无需手动清缓存

## 安装

刷入 `LinkeTun.zip`。如果设备上还有其他xray代理模块，请先停用，避免两个 TUN 冲突。

## 构建

```bash
bash scripts/fetch-deps.sh v26.11.9 2.20.0
bash scripts/build-module.sh
```

## 已知限制

- Xray 不支持 Hysteria2 / TUIC，相关分享链接会被跳过。
- DoH 上游为 1.1.1.1 / 8.8.8.8，以 `--insecure` 运行，不校验上游证书。
- 节点切换会重写配置并重启 Xray。
- 测速是 TCP 连接延迟，不是真实代理延迟。

## License

MIT。原项目版权归 MihomoTProxy contributors，LinkeTun 新增代码版权归 Linke；第三方组件见 `THIRD_PARTY_NOTICES.md`。
