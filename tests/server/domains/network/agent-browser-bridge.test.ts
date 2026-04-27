import { describe, expect, it, vi, afterEach } from 'vitest';
import { AgentBrowserBridgeHandlers } from '@server/domains/network/handlers/agent-browser-bridge-handlers';

function parseJsonResponse(resp: any) {
  return JSON.parse(resp.content[0].text);
}

describe('AgentBrowserBridgeHandlers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('starts agent-browser persistent network monitor through /link', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ r: { status: 'ok', tabId: '42' } }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const handler = new AgentBrowserBridgeHandlers();
    const resp = await handler.handleAgentBrowserBridge({
      action: 'start',
      tabId: 42,
      captureBodies: true,
      maxBodyChars: 2048,
      bridgeUrl: 'http://127.0.0.1:18766',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:18766/link',
      expect.objectContaining({ method: 'POST' }),
    );
    const firstCall = fetchMock.mock.calls[0]!;
    const body = JSON.parse(firstCall[1].body);
    expect(body).toMatchObject({
      cmd: 'network_monitor',
      action: 'start',
      tabId: 42,
      captureBodies: true,
      maxBodyChars: 2048,
    });
    expect(parseJsonResponse(resp)).toMatchObject({ status: 'ok', tabId: '42' });
  });

  it('reads captured events through /link', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        r: { status: 'ok', total: 1, events: [{ event: 'Network.requestWillBeSent' }] },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const handler = new AgentBrowserBridgeHandlers();
    const resp = await handler.handleAgentBrowserBridge({ action: 'events', tabId: 42, limit: 10 });

    const firstCall = fetchMock.mock.calls[0]!;
    const body = JSON.parse(firstCall[1].body);
    expect(body).toMatchObject({ cmd: 'network_monitor', action: 'events', tabId: 42, limit: 10 });
    expect(parseJsonResponse(resp).events[0].event).toBe('Network.requestWillBeSent');
  });
});
