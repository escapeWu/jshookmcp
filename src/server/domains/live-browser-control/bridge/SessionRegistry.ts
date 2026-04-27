export type LiveBridgeClient = {
  send(message: string): void;
};

export type BrowserTabInfo = {
  id: number | string;
  url?: string;
  title?: string;
  [key: string]: unknown;
};

export type BrowserSessionInfo = {
  url?: string;
  title?: string;
  connected_at?: number;
  type?: 'ws' | 'http' | 'ext_ws';
  [key: string]: unknown;
};

export type BrowserSessionSnapshot = {
  id: string;
  url?: string;
  title?: string;
  connected_at?: number;
  type?: string;
  [key: string]: unknown;
};

type SessionRecord = {
  id: string;
  info: BrowserSessionInfo;
  client: LiveBridgeClient;
  connectAt: number;
  disconnectAt?: number;
};

type SessionRegistryOptions = {
  now?: () => number;
};

export class SessionRegistry {
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly now: () => number;

  defaultSessionId?: string;
  latestSessionId?: string;

  constructor(options: SessionRegistryOptions = {}) {
    this.now = options.now ?? (() => Date.now() / 1000);
  }

  registerClient(
    sessionId: string | number,
    client: LiveBridgeClient,
    info: BrowserSessionInfo,
  ): void {
    const id = String(sessionId);
    const existing = this.sessions.get(id);
    const nextInfo: BrowserSessionInfo = {
      ...info,
      connected_at: info.connected_at ?? this.now(),
      type: info.type ?? 'ws',
    };

    if (existing) {
      existing.info = nextInfo;
      existing.client = client;
      existing.connectAt = this.now();
      existing.disconnectAt = undefined;
    } else {
      this.sessions.set(id, {
        id,
        info: nextInfo,
        client,
        connectAt: this.now(),
      });
      if (this.defaultSessionId === undefined) this.defaultSessionId = id;
    }
    this.latestSessionId = id;
  }

  registerExtensionTabs(tabs: BrowserTabInfo[], client: LiveBridgeClient): void {
    const currentIds = new Set(tabs.map((tab) => String(tab.id)));

    for (const session of this.sessions.values()) {
      if (session.info.type === 'ext_ws' && !currentIds.has(session.id)) {
        session.disconnectAt = this.now();
        if (this.defaultSessionId === session.id) this.defaultSessionId = undefined;
      }
    }

    for (const tab of tabs) {
      const { id: _id, ...tabInfo } = tab;
      this.registerClient(tab.id, client, {
        ...tabInfo,
        url: typeof tab.url === 'string' ? tab.url : '',
        title: typeof tab.title === 'string' ? tab.title : '',
        connected_at: this.now(),
        type: 'ext_ws',
      });
    }

    if (this.defaultSessionId === undefined) {
      this.defaultSessionId = this.getActiveSessions()[0]?.id;
    }
  }

  unregisterClient(client: LiveBridgeClient): void {
    for (const session of this.sessions.values()) {
      if (session.client === client) session.disconnectAt = this.now();
    }
  }

  resolveSession(sessionId?: string | number | null): SessionRecord | undefined {
    const id =
      sessionId === undefined || sessionId === null ? this.defaultSessionId : String(sessionId);
    if (id === undefined) return undefined;
    const session = this.sessions.get(id);
    if (!session || !this.isActive(session)) return undefined;
    return session;
  }

  getActiveSessions(): BrowserSessionSnapshot[] {
    return [...this.sessions.values()]
      .filter((session) => this.isActive(session))
      .map((session) => ({
        id: session.id,
        ...session.info,
      }));
  }

  private isActive(session: SessionRecord): boolean {
    return session.disconnectAt === undefined;
  }
}
