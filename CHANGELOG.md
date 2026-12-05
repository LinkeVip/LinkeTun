# Changelog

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
