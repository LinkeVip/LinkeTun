<p align="center"><img src="module/icon.png" width="120" alt="LinkeTun"></p>

# LinkeTun (Xray)

LinkeTun 是以 **Xray-core** 为内核、**hev-socks5-tunnel** 创建 TUN 的 Root 模块，不占用 VpnService，内置 WebUI。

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
- 版本号 `2.1.0`（versionCode 21）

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

不再使用：

```text
subs.tsv / sub_<id>.yaml / p_<id>.yaml
```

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
