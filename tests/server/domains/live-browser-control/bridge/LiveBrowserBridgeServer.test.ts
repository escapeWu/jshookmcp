import { describe, expect, it, vi } from 'vitest';

import { LiveBrowserBridgeServer } from '@server/domains/live-browser-control/bridge/LiveBrowserBridgeServer';

describe('LiveBrowserBridgeServer compatible /link command handling', () => {
  it('handles extension tab updates, get_all_sessions, execute_js results, and network monitor status', async () => {
    const client = { send: vi.fn() };
    const bridge = new LiveBrowserBridgeServer({ idFactory: () => 'exec-1', now: () => 1000 });

    bridge.handleExtensionMessage(
      {
        type: 'tabs_update',
        tabs: [{ id: 42, url: 'https://example.test/', title: 'Example' }],
      },
      client,
    );

    await expect(bridge.handleLinkCommand({ cmd: 'get_all_sessions' })).resolves.toEqual([
      expect.objectContaining({
        id: '42',
        url: 'https://example.test/',
        title: 'Example',
        type: 'ext_ws',
      }),
    ]);

    const pending = bridge.handleLinkCommand({
      cmd: 'execute_js',
      sessionId: 42,
      code: 'return location.href',
      timeout: 1,
    });
    expect(client.send).toHaveBeenCalledWith(
      JSON.stringify({ id: 'exec-1', code: 'return location.href', tabId: 42 }),
    );

    bridge.handleExtensionMessage({ type: 'ack', id: 'exec-1' }, client);
    bridge.handleExtensionMessage(
      { type: 'result', id: 'exec-1', result: 'https://example.test/' },
      client,
    );

    await expect(pending).resolves.toEqual({ data: 'https://example.test/' });

    bridge.handleExtensionMessage(
      {
        type: 'network_event',
        tabId: 42,
        event: 'Network.responseReceived',
        params: { requestId: 'r1', response: { url: 'https://example.test/api', status: 200 } },
      },
      client,
    );

    await expect(
      bridge.handleLinkCommand({ cmd: 'network_monitor', action: 'status' }),
    ).resolves.toMatchObject({
      status: 'ok',
      total_events: 1,
      by_tab: { '42': 1 },
    });
  });

  it('starts and stops network monitor through the extension session command path', async () => {
    const client = { send: vi.fn() };
    const bridge = new LiveBrowserBridgeServer({ idFactory: () => 'monitor-1', now: () => 1000 });

    bridge.handleExtensionMessage(
      { type: 'tabs_update', tabs: [{ id: 42, url: 'https://example.test/' }] },
      client,
    );

    const pending = bridge.handleLinkCommand({
      cmd: 'network_monitor',
      action: 'start',
      tabId: 42,
      captureBodies: false,
      maxBodyChars: 4096,
    });

    expect(client.send).toHaveBeenCalledWith(
      JSON.stringify({
        id: 'monitor-1',
        code: JSON.stringify({
          cmd: 'network_monitor',
          action: 'start',
          tabId: 42,
          captureBodies: false,
          maxBodyChars: 4096,
        }),
        tabId: 42,
      }),
    );

    bridge.handleExtensionMessage(
      { type: 'result', id: 'monitor-1', result: { status: 'ok' } },
      client,
    );

    await expect(pending).resolves.toMatchObject({
      status: 'ok',
      tabId: '42',
      bridge_result: { status: 'ok' },
    });
    await expect(
      bridge.handleLinkCommand({ cmd: 'network_monitor', action: 'events', tabId: 42 }),
    ).resolves.toMatchObject({
      status: 'ok',
      events: [],
    });
  });

  it('starts a WebSocket endpoint on the configured host and reports the actual port', async () => {
    const bridge = new LiveBrowserBridgeServer({
      wsPort: 0,
      idFactory: () => 'ws-exec-1',
      now: () => 1000,
    });

    await bridge.startWsServer();

    expect(bridge.actualWsPort).toBeGreaterThan(0);
    await bridge.stopWsServer();
  });
});
