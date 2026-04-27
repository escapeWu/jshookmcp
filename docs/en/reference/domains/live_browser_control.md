# Live Browser Control

Domain: `live_browser_control`

Live browser control domain for the user current real Chrome session, preserving login state while exposing JS, CDP, and Network event capture.

## Profiles

- workflow
- full

## Typical scenarios

- Reuse the current Chrome login state
- Control real tabs through JS and CDP
- Capture persistent Network events and response bodies

## Common combinations

- live_browser_control + network
- live_browser_control + debugger

## Representative tools

- `live_browser_extension_path` — Return the local unpacked Chrome extension path for live browser control.
- `live_browser_status` — Return status for the live real-Chrome bridge and active Network monitors.
- `live_browser_list_tabs` — List scriptable tabs from the live user Chrome session.
- `live_browser_switch_tab` — Switch/focus a real Chrome tab by tab id.
- `live_browser_open_url` — Open or navigate the live browser to a URL.
- `live_browser_execute_js` — Execute JavaScript in the live user Chrome tab.
- `live_browser_cdp_command` — Run one Chrome DevTools Protocol command against a live Chrome tab.
- `live_browser_cdp_batch` — Run a batch of live Chrome bridge commands.
- `live_browser_get_cookies` — Read cookies for the current or specified live Chrome tab.
- `live_browser_network_monitor` — Start/stop/status persistent CDP Network monitoring in the live Chrome bridge.

## Full tool list (12)

| Tool | Description |
| --- | --- |
| `live_browser_extension_path` | Return the local unpacked Chrome extension path for live browser control. |
| `live_browser_status` | Return status for the live real-Chrome bridge and active Network monitors. |
| `live_browser_list_tabs` | List scriptable tabs from the live user Chrome session. |
| `live_browser_switch_tab` | Switch/focus a real Chrome tab by tab id. |
| `live_browser_open_url` | Open or navigate the live browser to a URL. |
| `live_browser_execute_js` | Execute JavaScript in the live user Chrome tab. |
| `live_browser_cdp_command` | Run one Chrome DevTools Protocol command against a live Chrome tab. |
| `live_browser_cdp_batch` | Run a batch of live Chrome bridge commands. |
| `live_browser_get_cookies` | Read cookies for the current or specified live Chrome tab. |
| `live_browser_network_monitor` | Start/stop/status persistent CDP Network monitoring in the live Chrome bridge. |
| `live_browser_network_events` | Read buffered live Chrome Network events captured by the bridge. |
| `live_browser_network_clear` | Clear buffered live Chrome Network events. |
