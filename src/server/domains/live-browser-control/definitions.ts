import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { tool } from '@server/registry/tool-builder';

export const liveBrowserControlTools: Tool[] = [
  tool('live_browser_extension_path', (t) =>
    t.desc('Return the local unpacked Chrome extension path for live browser control.').readOnly(),
  ),
  tool('live_browser_status', (t) =>
    t.desc('Return status for the live real-Chrome bridge and active Network monitors.').readOnly(),
  ),
  tool('live_browser_list_tabs', (t) =>
    t.desc('List scriptable tabs from the live user Chrome session.').readOnly(),
  ),
  tool('live_browser_switch_tab', (t) =>
    t
      .desc('Switch/focus a real Chrome tab by tab id.')
      .number('tabId', 'Chrome tab id')
      .required('tabId'),
  ),
  tool('live_browser_open_url', (t) =>
    t
      .desc('Open or navigate the live browser to a URL.')
      .string('url', 'HTTP/HTTPS URL')
      .number('tabId', 'Optional existing Chrome tab id')
      .required('url'),
  ),
  tool('live_browser_execute_js', (t) =>
    t
      .desc('Execute JavaScript in the live user Chrome tab.')
      .string('code', 'JavaScript source code')
      .number('tabId', 'Chrome tab id')
      .string('sessionId', 'Chrome tab/session id as string')
      .required('code'),
  ),
  tool('live_browser_cdp_command', (t) =>
    t
      .desc('Run one Chrome DevTools Protocol command against a live Chrome tab.')
      .string('method', 'CDP method, e.g. Network.enable')
      .object('params', {}, 'CDP params')
      .number('tabId', 'Chrome tab id')
      .required('method'),
  ),
  tool('live_browser_cdp_batch', (t) =>
    t
      .desc('Run a batch of live Chrome bridge commands.')
      .array('commands', { type: 'object', additionalProperties: true }, 'Bridge command objects')
      .number('tabId', 'Optional default Chrome tab id')
      .required('commands'),
  ),
  tool('live_browser_get_cookies', (t) =>
    t
      .desc('Read cookies for the current or specified live Chrome tab.')
      .number('tabId', 'Chrome tab id')
      .string('url', 'Optional URL override')
      .readOnly(),
  ),
  tool('live_browser_network_monitor', (t) =>
    t
      .desc('Start/stop/status persistent CDP Network monitoring in the live Chrome bridge.')
      .enum('action', ['start', 'stop', 'status'], 'Network monitor action')
      .number('tabId', 'Chrome tab id')
      .string('sessionId', 'Chrome tab/session id as string')
      .boolean('captureBodies', 'Capture response bodies on loadingFinished', { default: true })
      .number('maxBodyChars', 'Maximum response body characters to retain', {
        default: 200000,
        minimum: 1024,
        maximum: 20000000,
      })
      .required('action'),
  ),
  tool('live_browser_network_events', (t) =>
    t
      .desc('Read buffered live Chrome Network events captured by the bridge.')
      .number('tabId', 'Chrome tab id')
      .string('sessionId', 'Chrome tab/session id as string')
      .number('limit', 'Maximum events to return', { default: 1000, minimum: 1, maximum: 20000 })
      .string('event', 'Exact Network.* event name filter')
      .string('urlPattern', 'URL substring filter')
      .readOnly(),
  ),
  tool('live_browser_network_clear', (t) =>
    t
      .desc('Clear buffered live Chrome Network events.')
      .number('tabId', 'Chrome tab id')
      .string('sessionId', 'Chrome tab/session id as string'),
  ),
];
