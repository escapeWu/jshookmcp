# Live Browser Control

域名：`live_browser_control`

连接用户当前真实 Chrome 会话的实时浏览器控制域，保留登录态并提供 JS/CDP/Network 事件能力。

## Profile

- workflow
- full

## 典型场景

- 复用当前 Chrome 登录态
- 真实标签页 JS/CDP 控制
- 持久 Network 事件与响应体捕获

## 常见组合

- live_browser_control + network
- live_browser_control + debugger

## 代表工具

- `live_browser_extension_path` — 返回 live browser control 的本地未打包 Chrome 扩展目录路径。
- `live_browser_status` — 待补充中文：Return status for the live real-Chrome bridge and active Network monitors.
- `live_browser_list_tabs` — 待补充中文：List scriptable tabs from the live user Chrome session.
- `live_browser_switch_tab` — 待补充中文：Switch/focus a real Chrome tab by tab id.
- `live_browser_open_url` — 待补充中文：Open or navigate the live browser to a URL.
- `live_browser_execute_js` — 待补充中文：Execute JavaScript in the live user Chrome tab.
- `live_browser_cdp_command` — 待补充中文：Run one Chrome DevTools Protocol command against a live Chrome tab.
- `live_browser_cdp_batch` — 待补充中文：Run a batch of live Chrome bridge commands.
- `live_browser_get_cookies` — 待补充中文：Read cookies for the current or specified live Chrome tab.
- `live_browser_network_monitor` — 待补充中文：Start/stop/status persistent CDP Network monitoring in the live Chrome bridge.

## 工具清单（12）

| 工具 | 说明 |
| --- | --- |
| `live_browser_extension_path` | 返回 live browser control 的本地未打包 Chrome 扩展目录路径。 |
| `live_browser_status` | 待补充中文：Return status for the live real-Chrome bridge and active Network monitors. |
| `live_browser_list_tabs` | 待补充中文：List scriptable tabs from the live user Chrome session. |
| `live_browser_switch_tab` | 待补充中文：Switch/focus a real Chrome tab by tab id. |
| `live_browser_open_url` | 待补充中文：Open or navigate the live browser to a URL. |
| `live_browser_execute_js` | 待补充中文：Execute JavaScript in the live user Chrome tab. |
| `live_browser_cdp_command` | 待补充中文：Run one Chrome DevTools Protocol command against a live Chrome tab. |
| `live_browser_cdp_batch` | 待补充中文：Run a batch of live Chrome bridge commands. |
| `live_browser_get_cookies` | 待补充中文：Read cookies for the current or specified live Chrome tab. |
| `live_browser_network_monitor` | 待补充中文：Start/stop/status persistent CDP Network monitoring in the live Chrome bridge. |
| `live_browser_network_events` | 待补充中文：Read buffered live Chrome Network events captured by the bridge. |
| `live_browser_network_clear` | 待补充中文：Clear buffered live Chrome Network events. |
