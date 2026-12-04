# LinkeTun 2.0 (Xray)

LinkeTun 2.0 是完全重写的版本：内核使用 **Xray-core**，TUN 由 **hev-socks5-tunnel** 创建，保持纯 Root 模块、不占用 VpnService。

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
```

新的运行时结构：

```text
/data/adb/linketun/
  bin/xray
  bin/hev-socks5-tunnel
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

不再使用：

```text
subs.tsv / sub_<id>.yaml / p_<id>.yaml
```

## 安装

刷入 `LinkeTun-Xray-v2.0.0.zip`。如果设备上还有旧版代理模块，请先停用，避免两个 TUN 冲突。

## 构建

```bash
bash scripts/fetch-deps.sh v26.11.9 2.20.0
bash scripts/build-module.sh
```

## 已知限制

- Xray 不支持 Hysteria2 / TUIC，相关分享链接会被跳过。
- DNS 目前走系统局域网 DNS，尚未做 Xray DNS 防泄漏。
- 节点切换会重写配置并重启 Xray。
- 测速是 TCP 连接延迟，不是真实代理延迟。

## License

MIT。原项目版权归 MihomoTProxy contributors，LinkeTun 新增代码版权归 Linke；第三方组件见 `THIRD_PARTY_NOTICES.md`。
