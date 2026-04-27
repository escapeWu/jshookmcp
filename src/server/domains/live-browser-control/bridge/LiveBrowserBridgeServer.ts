import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import type { Duplex } from 'node:stream';

import {
  NetworkEventBuffer,
  type NetworkEventInput,
} from '@server/domains/live-browser-control/bridge/NetworkEventBuffer';
import {
  SessionRegistry,
  type LiveBridgeClient,
} from '@server/domains/live-browser-control/bridge/SessionRegistry';

type JsonObject = Record<string, unknown>;

type LiveBrowserBridgeServerOptions = {
  host?: string;
  httpPort?: number;
  wsPort?: number;
  registry?: SessionRegistry;
  networkEvents?: NetworkEventBuffer;
  idFactory?: () => string;
  now?: () => number;
};

type PendingExecution = {
  resolve: (value: JsonObject) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  acked: boolean;
};

function asObject(value: unknown): JsonObject {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonObject) : {};
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asSessionId(value: unknown): string | number | null | undefined {
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    value === null ||
    value === undefined
  )
    return value;
  return String(value);
}

export class LiveBrowserBridgeServer {
  readonly host: string;
  readonly httpPort: number;
  readonly wsPort: number;
  readonly registry: SessionRegistry;
  readonly networkEvents: NetworkEventBuffer;

  private readonly idFactory: () => string;
  private readonly now: () => number;
  private readonly pending = new Map<string, PendingExecution>();
  private httpServer?: Server;
  private wsServer?: Server;

  constructor(options: LiveBrowserBridgeServerOptions = {}) {
    this.host = options.host ?? process.env.LIVE_BROWSER_BRIDGE_HOST ?? '127.0.0.1';
    this.wsPort =
      options.wsPort ?? Number.parseInt(process.env.LIVE_BROWSER_WS_PORT ?? '18765', 10);
    this.httpPort =
      options.httpPort ?? Number.parseInt(process.env.LIVE_BROWSER_HTTP_PORT ?? '18766', 10);
    this.now = options.now ?? (() => Date.now() / 1000);
    this.registry = options.registry ?? new SessionRegistry({ now: this.now });
    this.networkEvents = options.networkEvents ?? new NetworkEventBuffer({ now: this.now });
    this.idFactory = options.idFactory ?? randomUUID;
  }

  handleExtensionMessage(raw: string | JsonObject, client: LiveBridgeClient): void {
    const data = typeof raw === 'string' ? (JSON.parse(raw) as JsonObject) : raw;
    const type = data.type;

    if (type === 'ready') {
      this.registry.registerClient(asString(data.sessionId), client, {
        url: asString(data.url),
        title: asString(data.title),
        connected_at: this.now(),
        type: 'ws',
      });
      return;
    }

    if (type === 'ext_ready' || type === 'tabs_update') {
      const tabs = Array.isArray(data.tabs) ? data.tabs.map((tab) => asObject(tab)) : [];
      this.registry.registerExtensionTabs(
        tabs.map((tab) => ({
          id: String(tab.id),
          url: asString(tab.url),
          title: asString(tab.title),
        })),
        client,
      );
      return;
    }

    if (type === 'ack') {
      const pending = this.pending.get(asString(data.id));
      if (pending) pending.acked = true;
      return;
    }

    if (type === 'network_event') {
      this.networkEvents.record(data as NetworkEventInput);
      return;
    }

    if (type === 'result' || type === 'error') {
      this.resolvePending(data, type === 'result');
    }
  }

  unregisterClient(client: LiveBridgeClient): void {
    this.registry.unregisterClient(client);
  }

  get actualWsPort(): number {
    const address = this.wsServer?.address();
    return typeof address === 'object' && address ? address.port : this.wsPort;
  }

  startWsServer(): Promise<void> {
    if (this.wsServer) return Promise.resolve();
    this.wsServer = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/plain' });
      response.end('live_browser_control websocket bridge');
    });
    this.wsServer.on('upgrade', (request, socket) => this.handleWsUpgrade(request, socket));
    return new Promise((resolve, reject) => {
      const onError = (error: Error): void => reject(error);
      this.wsServer?.once('error', onError);
      this.wsServer?.listen(this.wsPort, this.host, () => {
        this.wsServer?.off('error', onError);
        resolve();
      });
    });
  }

  async stopWsServer(): Promise<void> {
    if (!this.wsServer) return;
    const server = this.wsServer;
    this.wsServer = undefined;
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }

  async handleLinkCommand(command: JsonObject): Promise<unknown> {
    const cmd = command.cmd;
    if (cmd === 'get_all_sessions') return this.registry.getActiveSessions();
    if (cmd === 'execute_js') {
      return this.executeJs({
        code: asString(command.code),
        sessionId: asSessionId(command.sessionId ?? command.tabId),
        timeout: asNumber(command.timeout, 15),
      });
    }
    if (cmd === 'network_monitor') return this.handleNetworkMonitor(command);
    if (cmd === 'find_session') return this.findSession(asString(command.url_pattern));
    return { error: `unknown command: ${String(cmd)}` };
  }

  async executeJs(args: {
    code: string;
    sessionId?: string | number | null;
    timeout?: number;
  }): Promise<JsonObject> {
    const session = this.registry.resolveSession(args.sessionId);
    if (!session)
      throw new Error(
        `session ${String(args.sessionId ?? this.registry.defaultSessionId)} is not connected`,
      );
    const id = this.idFactory();
    const payload: JsonObject = { id, code: args.code };
    if (session.info.type === 'ext_ws') payload.tabId = Number.parseInt(session.id, 10);

    const waitForResult = new Promise<JsonObject>((resolve, reject) => {
      const timer = setTimeout(
        () => {
          const pending = this.pending.get(id);
          const acked = pending?.acked ?? false;
          this.pending.delete(id);
          resolve({
            result: `No response data in ${args.timeout ?? 15}s (${acked ? 'ACK received' : 'no ACK'})`,
          });
        },
        Math.max(1, (args.timeout ?? 15) * 1000),
      );
      this.pending.set(id, { resolve, reject, timer, acked: false });
    });

    session.client.send(JSON.stringify(payload));
    return waitForResult;
  }

  startHttpServer(): Promise<void> {
    if (this.httpServer) return Promise.resolve();
    this.httpServer = createServer((request, response) => {
      void this.handleHttpRequest(request, response);
    });
    return new Promise((resolve, reject) => {
      const onError = (error: Error): void => reject(error);
      this.httpServer?.once('error', onError);
      this.httpServer?.listen(this.httpPort, this.host, () => {
        this.httpServer?.off('error', onError);
        resolve();
      });
    });
  }

  async stopHttpServer(): Promise<void> {
    if (!this.httpServer) return;
    const server = this.httpServer;
    this.httpServer = undefined;
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }

  private async handleNetworkMonitor(command: JsonObject): Promise<unknown> {
    const action = asString(command.action, 'status');
    const tabId = command.tabId ?? command.sessionId;
    if (action === 'status') return this.networkEvents.status();
    if (action === 'events') {
      return this.networkEvents.getEvents({
        tabId: tabId as string | number | undefined,
        limit: asNumber(command.limit, 1000),
        event: typeof command.event === 'string' ? command.event : undefined,
        urlPattern: typeof command.urlPattern === 'string' ? command.urlPattern : undefined,
      });
    }
    if (action === 'clear')
      return this.networkEvents.clear({ tabId: tabId as string | number | undefined });
    if (action === 'start' || action === 'stop')
      return this.forwardNetworkMonitorCommand(action, command);
    return { error: `unknown network_monitor action: ${action}` };
  }

  private async forwardNetworkMonitorCommand(
    action: 'start' | 'stop',
    command: JsonObject,
  ): Promise<JsonObject> {
    const tabId = command.tabId ?? command.sessionId ?? this.registry.defaultSessionId;
    if (tabId === undefined) throw new Error('tab_id/session_id is required');
    const numericTabId = Number.parseInt(String(tabId), 10);
    const payload: JsonObject = { cmd: 'network_monitor', action, tabId: numericTabId };
    if (action === 'start') {
      payload.captureBodies = asBoolean(command.captureBodies, true);
      payload.maxBodyChars = asNumber(command.maxBodyChars, 200000);
    }
    const result = await this.executeJs({
      code: JSON.stringify(payload),
      sessionId: asSessionId(tabId),
      timeout: action === 'start' ? 20 : 10,
    });
    this.networkEvents.monitors[String(tabId)] =
      action === 'start'
        ? {
            active: true,
            capture_bodies: payload.captureBodies,
            max_body_chars: payload.maxBodyChars,
            started_at: this.now(),
          }
        : { active: false, stopped_at: this.now() };
    return { status: 'ok', tabId: String(tabId), bridge_result: result.data ?? result };
  }

  private findSession(urlPattern: string): unknown[] {
    const sessions = this.registry.getActiveSessions();
    if (!urlPattern) {
      const latest = sessions.find((session) => session.id === this.registry.latestSessionId);
      return latest ? [[latest.id, latest]] : [];
    }
    return sessions
      .filter((session) => String(session.url ?? '').includes(urlPattern))
      .map((session) => [session.id, session]);
  }

  private resolvePending(data: JsonObject, success: boolean): void {
    const id = asString(data.id);
    const pending = this.pending.get(id);
    if (!pending) return;
    this.pending.delete(id);
    clearTimeout(pending.timer);
    if (success)
      pending.resolve({
        data: data.result,
        ...(Array.isArray(data.newTabs) ? { newTabs: data.newTabs } : {}),
      });
    else pending.reject(new Error(asString(data.error, 'unknown browser bridge error')));
  }

  private handleWsUpgrade(request: IncomingMessage, socket: Duplex): void {
    const key = request.headers['sec-websocket-key'];
    if (typeof key !== 'string') {
      socket.destroy();
      return;
    }
    const accept = createHash('sha1')
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '',
        '',
      ].join('\r\n'),
    );
    const client: LiveBridgeClient = {
      send: (message: string) => socket.write(this.encodeWsTextFrame(message)),
    };
    socket.on('data', (chunk) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      for (const message of this.decodeWsTextFrames(buffer))
        this.handleExtensionMessage(message, client);
    });
    socket.on('close', () => this.unregisterClient(client));
    socket.on('error', () => this.unregisterClient(client));
  }

  private encodeWsTextFrame(message: string): Buffer {
    const body = Buffer.from(message, 'utf8');
    if (body.length < 126) return Buffer.concat([Buffer.from([0x81, body.length]), body]);
    const header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(body.length, 2);
    return Buffer.concat([header, body]);
  }

  private decodeWsTextFrames(chunk: Buffer): string[] {
    const messages: string[] = [];
    let offset = 0;
    while (offset + 2 <= chunk.length) {
      const opcode = chunk[offset] ?? 0;
      const second = chunk[offset + 1] ?? 0;
      let length = second & 0x7f;
      let headerLength = 2;
      if (length === 126) {
        if (offset + 4 > chunk.length) break;
        length = chunk.readUInt16BE(offset + 2);
        headerLength = 4;
      } else if (length === 127) {
        break;
      }
      const masked = (second & 0x80) !== 0;
      const maskLength = masked ? 4 : 0;
      const frameStart = offset + headerLength + maskLength;
      const frameEnd = frameStart + length;
      if (frameEnd > chunk.length) break;
      if ((opcode & 0x0f) === 0x8) break;
      const body = Buffer.from(chunk.subarray(frameStart, frameEnd));
      if (masked) {
        const mask = chunk.subarray(offset + headerLength, offset + headerLength + 4);
        for (let i = 0; i < body.length; i += 1) body[i] = (body[i] ?? 0) ^ (mask[i % 4] ?? 0);
      }
      if ((opcode & 0x0f) === 0x1) messages.push(body.toString('utf8'));
      offset = frameEnd;
    }
    return messages;
  }

  private async handleHttpRequest(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    if (request.url !== '/link' || request.method !== 'POST') {
      response.writeHead(404, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: 'not found' }));
      return;
    }
    try {
      const body = await this.readRequestJson(request);
      const result = await this.handleLinkCommand(body);
      response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({ r: result }));
    } catch (error) {
      response.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
      response.end(
        JSON.stringify({ r: { error: error instanceof Error ? error.message : String(error) } }),
      );
    }
  }

  private readRequestJson(request: IncomingMessage): Promise<JsonObject> {
    return new Promise((resolve, reject) => {
      let data = '';
      request.setEncoding('utf8');
      request.on('data', (chunk: string) => {
        data += chunk;
      });
      request.on('end', () => {
        try {
          resolve(asObject(JSON.parse(data || '{}')));
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
      request.on('error', reject);
    });
  }
}
