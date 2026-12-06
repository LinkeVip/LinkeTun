# Changelog

## 3.0

- 概览页新增 IP 连通性测试：并发 2、按卡片顺序显示、按钮带进度与禁用状态
- 连通性测试按分流路径测量 TTFB：国内直连、境外代理，使用 socks5h 由 Xray 按域名分流
- DNS 改为 Xray 原生解析：国内域名走 223.5.5.5 直连，境外域名走 DoH 经代理
- eBPF DNS 重定向放行 uid 0，修复 Xray 自身 DNS 被劫持导致的解析回环与国内站点绕行代理
- eBPF 加载器改为自包含（不再依赖 bpftool），开机自动挂载、停止自动卸载
- eBPF 状态改用 run/bpf.ok 标记，设置页可直接查看
- 修复白名单模式下 watchdog 误判规则缺失、每 10 秒重放的问题
- 路由规则检查增加当前接口 fwmark 校验；清理历史遗留的 LAN pref 5 规则
- 直连模式改为停止内核，旧的 direct 配置会自动迁移
- 设置页显示 dnsproxy 与 eBPF 状态，移除无效的 DNS 污染检测
- 开机等待上限改为 120 秒；WebUI 资源版本刷新
- 已知问题：Android netd 缓存刷新命令在目标 ROM 不可用，旧缓存需等待 TTL 自然过期
- 后续计划：下一大版本切换到 sing-box 内核

## 2.2.6

- 修复 supervisor 大小写匹配导致重复 watchdog、发热
- up.sh 降为每 30 秒执行
- iptables 全部加 -w 5，避免 xtables 锁冲突
- state.json 权限改为 600
- 卸载时清理运行目录和临时文件
- dnsproxy 存活判断只匹配真实进程
- 探测失败冷却时间指数增长

## 2.2.5

- 修复 supervisor 的 watchdog 匹配大小写错误，避免重复拉起多个 watchdog 导致发热
- up.sh 从每 10 秒降为每 30 秒执行，降低 CPU 与 iptables 压力

## 2.2.4

- 模块描述改为内核状态在第一行、模块介绍换行显示（KSU override.description）

## 2.2.3

- 接口检测改为混合模式：优先已知网卡，再从默认路由动态发现 ccmni*/eth0/rmnet0 等
- up.sh 的 fwmark 规则改为枚举所有物理网卡

## 2.2.2

- 模块 ID 改为 `LinkeTun`，适配 KernelSU 官方模块库
- 模块目录路径同步为 `/data/adb/modules/LinkeTun`

## 2.2.1

- 修复 v2.2.0 发布 tag 被不可变发布占用的问题，重新发布

## 2.2.0

- 新增 LinkeTun 图标（LT + 纸飞机 + 横线）
- 日志大小限制：xray 5MB / tunnel 2MB / dnsproxy 1MB / route 1MB / watchdog 256KB
- watchdog 拆分为 supervisor + watchdog，watchdog 被系统杀死后自动拉起
- 手动停止后不会被 watchdog 自动启动（start 拒绝，resume 显式恢复）
- 清理旧备份、临时文件与 198MB 历史日志
- 准备加入 KernelSU 官方模块库（module.yaml）

## 2.1.0

- 修复安装脚本未复制 `dnsproxy`，DoH DNS 代理正式生效
- 接口检测跳过 NO-CARRIER / state DOWN 网卡，支持 rmnet_data5/6，优先复用在线接口
- 记录接口 IP，接口地址变化时重启核心
- dnsproxy 重启时等待旧进程退出并清理重复进程
- 设置页显示活动接口与 UP 状态，打开前刷新
- versionCode 21

## 2.0.0

- 内核使用 Xray-core + hev-socks5-tunnel
- 全新 `/data/adb/linketun` 运行时结构
- 新 `state.json` 存储，废弃旧 `subs.tsv` / `p_<id>.yaml`
- 新 WebUI 数据层，保留原 WebUI 外观
- 订阅添加/更新/删除/重命名
- 节点按订阅分组、切换、TCP 测速
- UID 黑/白名单 ip rule
- IPv6 绕过
- fwmark + Android 网络表路由，解决 Xray 回环
- 开机自启
- 不再依赖旧版模块
