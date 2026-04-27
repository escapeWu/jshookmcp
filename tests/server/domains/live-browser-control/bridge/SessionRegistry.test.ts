import { describe, expect, it, vi } from 'vitest';

import { SessionRegistry } from '@server/domains/live-browser-control/bridge/SessionRegistry';

describe('SessionRegistry', () => {
  it('registers extension tab updates as active ext_ws sessions and marks missing tabs disconnected', () => {
    const registry = new SessionRegistry({ now: () => 1000 });
    const client = { send: vi.fn() };

    registry.registerExtensionTabs(
      [
        { id: 41, url: 'https://example.test/a', title: 'A' },
        { id: 42, url: 'https://example.test/b', title: 'B' },
      ],
      client,
    );

    expect(registry.getActiveSessions()).toEqual([
      expect.objectContaining({
        id: '41',
        url: 'https://example.test/a',
        title: 'A',
        type: 'ext_ws',
      }),
      expect.objectContaining({
        id: '42',
        url: 'https://example.test/b',
        title: 'B',
        type: 'ext_ws',
      }),
    ]);
    expect(registry.defaultSessionId).toBe('41');
    expect(registry.latestSessionId).toBe('42');

    registry.registerExtensionTabs(
      [{ id: 42, url: 'https://example.test/b2', title: 'B2' }],
      client,
    );

    expect(registry.getActiveSessions()).toEqual([
      expect.objectContaining({
        id: '42',
        url: 'https://example.test/b2',
        title: 'B2',
        type: 'ext_ws',
      }),
    ]);
    expect(registry.resolveSession('41')).toBeUndefined();
  });
});
