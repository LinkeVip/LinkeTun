# Changelog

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
