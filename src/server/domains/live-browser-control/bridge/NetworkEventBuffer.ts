export type NetworkEventInput = {
  type?: string;
  timestamp?: number;
  tabId?: string | number;
  event?: string;
  params?: Record<string, unknown>;
  url?: string;
  method?: string;
  status?: number;
  mimeType?: string;
  body?: unknown;
  base64Encoded?: boolean;
  bodyError?: string;
};

export type NetworkEventRecord = {
  seq: number;
  timestamp: number;
  tabId: string;
  event: string;
  requestId?: unknown;
  loaderId?: unknown;
  url?: unknown;
  method?: unknown;
  status?: unknown;
  mimeType?: unknown;
  encodedDataLength?: unknown;
  body?: unknown;
  base64Encoded?: boolean;
  bodyError?: string;
  params: Record<string, unknown>;
};

type NetworkEventBufferOptions = {
  limit?: number;
  now?: () => number;
};

export type NetworkEventQuery = {
  tabId?: string | number;
  limit?: number;
  event?: string;
  urlPattern?: string;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export class NetworkEventBuffer {
  private readonly events: NetworkEventRecord[] = [];
  private readonly limit: number;
  private readonly now: () => number;
  readonly monitors: Record<string, Record<string, unknown>> = {};

  constructor(options: NetworkEventBufferOptions = {}) {
    this.limit = options.limit ?? 20000;
    this.now = options.now ?? (() => Date.now() / 1000);
  }

  record(input: NetworkEventInput): NetworkEventRecord {
    const params = asRecord(input.params);
    const request = asRecord(params.request);
    const response = asRecord(params.response);
    const event: NetworkEventRecord = {
      seq: this.events.length + 1,
      timestamp: input.timestamp ?? this.now(),
      tabId: String(input.tabId ?? ''),
      event: input.event ?? '',
      requestId: params.requestId,
      loaderId: params.loaderId,
      url: request.url ?? response.url ?? input.url,
      method: request.method ?? input.method,
      status: response.status ?? input.status,
      mimeType: response.mimeType ?? input.mimeType,
      encodedDataLength: params.encodedDataLength,
      body: input.body,
      base64Encoded: input.base64Encoded,
      bodyError: input.bodyError,
      params,
    };
    this.events.push(event);
    if (this.events.length > this.limit) this.events.splice(0, this.events.length - this.limit);
    return event;
  }

  status(): {
    status: 'ok';
    total_events: number;
    monitors: Record<string, Record<string, unknown>>;
    by_tab: Record<string, number>;
  } {
    const byTab: Record<string, number> = {};
    for (const event of this.events) byTab[event.tabId] = (byTab[event.tabId] ?? 0) + 1;
    return {
      status: 'ok',
      total_events: this.events.length,
      monitors: this.monitors,
      by_tab: byTab,
    };
  }

  getEvents(query: NetworkEventQuery = {}): {
    status: 'ok';
    total: number;
    events: NetworkEventRecord[];
  } {
    let items = [...this.events];
    if (query.tabId !== undefined) {
      const tabId = String(query.tabId);
      items = items.filter((event) => event.tabId === tabId);
    }
    if (query.event) items = items.filter((event) => event.event === query.event);
    if (query.urlPattern) {
      items = items.filter((event) => String(event.url ?? '').includes(query.urlPattern ?? ''));
    }
    const max = query.limit ?? 1000;
    items = items.slice(-max);
    return { status: 'ok', total: items.length, events: items };
  }

  clear(query: Pick<NetworkEventQuery, 'tabId'> = {}): {
    status: 'ok';
    cleared: number;
    remaining: number;
  } {
    const before = this.events.length;
    if (query.tabId === undefined) {
      this.events.splice(0, this.events.length);
    } else {
      const tabId = String(query.tabId);
      for (let i = this.events.length - 1; i >= 0; i -= 1) {
        if (this.events[i]?.tabId === tabId) this.events.splice(i, 1);
      }
    }
    return { status: 'ok', cleared: before - this.events.length, remaining: this.events.length };
  }
}
