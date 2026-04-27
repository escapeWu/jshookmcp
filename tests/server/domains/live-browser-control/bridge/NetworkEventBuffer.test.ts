import { describe, expect, it } from 'vitest';

import { NetworkEventBuffer } from '@server/domains/live-browser-control/bridge/NetworkEventBuffer';

describe('NetworkEventBuffer', () => {
  it('normalizes, filters, limits, and clears Chrome Network events', () => {
    const buffer = new NetworkEventBuffer({ limit: 2, now: () => 1234 });

    buffer.record({
      type: 'network_event',
      tabId: 42,
      event: 'Network.requestWillBeSent',
      params: { requestId: '1', request: { url: 'https://api.test/a', method: 'GET' } },
    });
    buffer.record({
      type: 'network_event',
      tabId: 42,
      event: 'Network.responseReceived',
      params: {
        requestId: '1',
        response: { url: 'https://api.test/a', status: 200, mimeType: 'application/json' },
      },
      body: '{"ok":true}',
    });
    buffer.record({
      type: 'network_event',
      tabId: 99,
      event: 'Network.responseReceived',
      params: { requestId: '2', response: { url: 'https://other.test/', status: 204 } },
    });

    expect(buffer.status()).toMatchObject({
      status: 'ok',
      total_events: 2,
      by_tab: { '42': 1, '99': 1 },
    });
    expect(
      buffer.getEvents({ tabId: 42, event: 'Network.responseReceived', urlPattern: 'api.test' }),
    ).toEqual({
      status: 'ok',
      total: 1,
      events: [
        expect.objectContaining({ tabId: '42', requestId: '1', status: 200, body: '{"ok":true}' }),
      ],
    });

    expect(buffer.clear({ tabId: 42 })).toEqual({ status: 'ok', cleared: 1, remaining: 1 });
  });
});
