import { describe, expect, it, vi } from 'vitest';

import { LiveBrowserControlHandlers } from '@server/domains/live-browser-control/handlers';
import type { ToolResponse } from '@server/types';

function unwrapJsonResponse(response: ToolResponse): Record<string, unknown> {
  const text = response.content.find((entry) => entry.type === 'text')?.text ?? '{}';
  return JSON.parse(text) as Record<string, unknown>;
}

function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as Response;
}

describe('LiveBrowserControlHandlers phase-1 bridge adapter', () => {
  it('forwards status to the agent-browser compatible /link endpoint', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ r: { status: 'ok', total_events: 3 } }));
    const handlers = new LiveBrowserControlHandlers({
      fetchImpl: fetchMock,
      bridgeUrl: 'http://127.0.0.1:18766',
    });

    const result = unwrapJsonResponse(await handlers.handleStatus({}));

    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:18766/link',
      expect.objectContaining({
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ cmd: 'network_monitor', action: 'status' }),
      }),
    );
    expect(result).toMatchObject({ success: true, status: 'ok', total_events: 3 });
  });

  it('forwards network monitor start options using the compatible payload shape', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ r: { status: 'ok', tabId: '42' } }));
    const handlers = new LiveBrowserControlHandlers({
      fetchImpl: fetchMock,
      bridgeUrl: 'http://bridge.local',
    });

    const result = unwrapJsonResponse(
      await handlers.handleNetworkMonitor({
        action: 'start',
        tabId: 42,
        captureBodies: true,
        maxBodyChars: 4096,
      }),
    );

    expect(fetchMock).toHaveBeenCalledWith(
      'http://bridge.local/link',
      expect.objectContaining({
        body: JSON.stringify({
          cmd: 'network_monitor',
          action: 'start',
          tabId: 42,
          captureBodies: true,
          maxBodyChars: 4096,
        }),
      }),
    );
    expect(result).toMatchObject({ success: true, status: 'ok', tabId: '42' });
  });

  it('returns structured failure for invalid network monitor actions', async () => {
    const fetchMock = vi.fn();
    const handlers = new LiveBrowserControlHandlers({ fetchImpl: fetchMock });

    const result = unwrapJsonResponse(await handlers.handleNetworkMonitor({ action: 'explode' }));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      success: false,
      error: 'Invalid network monitor action: explode',
    });
  });

  it('uses an injected in-process bridge when no bridgeUrl is provided', async () => {
    const bridgeServer = {
      handleLinkCommand: vi.fn().mockResolvedValue({ status: 'ok', total_events: 7 }),
    };
    const handlers = new LiveBrowserControlHandlers({ bridgeServer });

    const result = unwrapJsonResponse(await handlers.handleStatus({}));

    expect(bridgeServer.handleLinkCommand).toHaveBeenCalledWith({
      cmd: 'network_monitor',
      action: 'status',
    });
    expect(result).toMatchObject({ success: true, status: 'ok', total_events: 7 });
  });

  it('starts the in-process bridge servers when no external bridgeUrl is configured', async () => {
    const bridgeServer = {
      handleLinkCommand: vi.fn(),
      startWsServer: vi.fn().mockResolvedValue(undefined),
      startHttpServer: vi.fn().mockResolvedValue(undefined),
    };
    const handlers = new LiveBrowserControlHandlers({ bridgeServer });

    await handlers.startBridgeServers();

    expect(bridgeServer.startWsServer).toHaveBeenCalledOnce();
    expect(bridgeServer.startHttpServer).toHaveBeenCalledOnce();
  });

  it('does not start in-process bridge servers when using an external bridgeUrl', async () => {
    const bridgeServer = {
      handleLinkCommand: vi.fn(),
      startWsServer: vi.fn().mockResolvedValue(undefined),
      startHttpServer: vi.fn().mockResolvedValue(undefined),
    };
    const handlers = new LiveBrowserControlHandlers({
      bridgeServer,
      bridgeUrl: 'http://127.0.0.1:18766',
    });

    await handlers.startBridgeServers();

    expect(bridgeServer.startWsServer).not.toHaveBeenCalled();
    expect(bridgeServer.startHttpServer).not.toHaveBeenCalled();
  });

  it('returns the packaged Chrome extension path', async () => {
    const handlers = new LiveBrowserControlHandlers({});

    const result = unwrapJsonResponse(await handlers.handleExtensionPath({}));

    expect(result).toMatchObject({ success: true });
    expect(result.extensionPath).toEqual(
      expect.stringMatching(/chrome-extension[/\\]live-browser-control$/),
    );
  });
});
