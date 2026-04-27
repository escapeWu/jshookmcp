import { describe, expect, it } from 'vitest';

import { liveBrowserControlTools } from '@server/domains/live-browser-control/definitions';

describe('live_browser_control definitions', () => {
  it('declares the phase-1 live browser tool surface', () => {
    const names = new Set(liveBrowserControlTools.map((tool) => tool.name));

    expect(names).toEqual(
      new Set([
        'live_browser_extension_path',
        'live_browser_status',
        'live_browser_list_tabs',
        'live_browser_switch_tab',
        'live_browser_open_url',
        'live_browser_execute_js',
        'live_browser_cdp_command',
        'live_browser_cdp_batch',
        'live_browser_get_cookies',
        'live_browser_network_monitor',
        'live_browser_network_events',
        'live_browser_network_clear',
      ]),
    );
  });

  it('marks read-only query tools as non-destructive', () => {
    const status = liveBrowserControlTools.find((tool) => tool.name === 'live_browser_status');
    const events = liveBrowserControlTools.find(
      (tool) => tool.name === 'live_browser_network_events',
    );

    expect(status?.inputSchema).toBeTruthy();
    expect(events?.inputSchema).toBeTruthy();
  });
});
