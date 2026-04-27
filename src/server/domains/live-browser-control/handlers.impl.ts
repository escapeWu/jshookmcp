import { LiveBrowserBridgeServer } from '@server/domains/live-browser-control/bridge/LiveBrowserBridgeServer';
import { getLiveBrowserExtensionPath } from '@server/domains/live-browser-control/extension-path';
import { asJsonResponse } from '@server/domains/shared/response';
import type { ToolResponse } from '@server/types';

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

type BridgeAction = 'start' | 'stop' | 'status' | 'events' | 'clear';

type LinkCommandBridge = {
  handleLinkCommand(command: Record<string, unknown>): Promise<unknown>;
  startWsServer?: () => Promise<void>;
  startHttpServer?: () => Promise<void>;
};

type BridgeOptions = {
  bridgeUrl?: string;
  fetchImpl?: FetchLike;
  bridgeServer?: LinkCommandBridge;
};

let defaultBridgeServer: LiveBrowserBridgeServer | undefined;

function getDefaultBridgeServer(): LiveBrowserBridgeServer {
  defaultBridgeServer ??= new LiveBrowserBridgeServer();
  return defaultBridgeServer;
}

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function isAddressInUse(error: unknown): boolean {
  return Boolean(
    error &&
    typeof error === 'object' &&
    'code' in error &&
    (error as { code?: unknown }).code === 'EADDRINUSE',
  );
}

function defaultBridgeHttpUrl(): string {
  const host = process.env.LIVE_BROWSER_BRIDGE_HOST ?? '127.0.0.1';
  const port = process.env.LIVE_BROWSER_HTTP_PORT ?? '18766';
  return `http://${host}:${port}`;
}

function ok(payload: unknown): ToolResponse {
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    return asJsonResponse({ success: true, ...(payload as Record<string, unknown>) });
  }
  return asJsonResponse({ success: true, result: payload });
}

function fail(error: string): ToolResponse {
  return asJsonResponse({ success: false, error });
}

export class LiveBrowserControlHandlers {
  handleExtensionPath(_args: Record<string, unknown>): ToolResponse {
    return ok({ extensionPath: getLiveBrowserExtensionPath() });
  }

  private readonly fetchImpl: FetchLike;
  private readonly defaultBridgeUrl?: string;
  private activeBridgeUrl?: string;
  private readonly bridgeServer: LinkCommandBridge;

  constructor(options: BridgeOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.defaultBridgeUrl = (options.bridgeUrl || process.env.AGENT_BROWSER_BRIDGE_URL)?.replace(
      /\/+$/,
      '',
    );
    this.activeBridgeUrl = this.defaultBridgeUrl;
    this.bridgeServer = options.bridgeServer ?? getDefaultBridgeServer();
  }

  async startBridgeServers(): Promise<void> {
    if (this.activeBridgeUrl) return;
    try {
      await this.bridgeServer.startWsServer?.();
      await this.bridgeServer.startHttpServer?.();
    } catch (error) {
      if (!isAddressInUse(error)) throw error;
      this.activeBridgeUrl = defaultBridgeHttpUrl();
    }
  }

  private bridgeUrl(args: Record<string, unknown>): string | undefined {
    const url = asString(args.bridgeUrl, this.activeBridgeUrl ?? '');
    return url ? url.replace(/\/+$/, '') : undefined;
  }

  private async postRaw(
    args: Record<string, unknown>,
    payload: Record<string, unknown>,
  ): Promise<ToolResponse> {
    const bridgeUrl = this.bridgeUrl(args);
    if (!bridgeUrl) {
      const body = (await this.bridgeServer.handleLinkCommand(payload)) as Record<string, unknown>;
      return ok(body);
    }
    const res = await this.fetchImpl(`${bridgeUrl}/link`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(`live browser bridge HTTP ${res.status}: ${await res.text()}`);
    }
    const data = (await res.json()) as { r?: unknown };
    const body = (data.r ?? data) as Record<string, unknown>;
    return ok(body);
  }

  private async postLink(
    args: Record<string, unknown>,
    action: BridgeAction,
  ): Promise<ToolResponse> {
    const payload: Record<string, unknown> = { cmd: 'network_monitor', action };
    if (args.tabId !== undefined) payload.tabId = args.tabId;
    if (args.sessionId !== undefined) payload.sessionId = args.sessionId;
    if (args.captureBodies !== undefined) payload.captureBodies = asBool(args.captureBodies, true);
    if (args.maxBodyChars !== undefined) payload.maxBodyChars = asNumber(args.maxBodyChars, 200000);
    if (args.limit !== undefined) payload.limit = asNumber(args.limit, 1000);
    if (args.event !== undefined) payload.event = args.event;
    if (args.urlPattern !== undefined) payload.urlPattern = args.urlPattern;
    return this.postRaw(args, payload);
  }

  async handleStatus(args: Record<string, unknown>): Promise<ToolResponse> {
    try {
      return await this.postLink(args, 'status');
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error));
    }
  }

  async handleNetworkMonitor(args: Record<string, unknown>): Promise<ToolResponse> {
    const action = asString(args.action, 'status');
    if (!['start', 'stop', 'status'].includes(action)) {
      return fail(`Invalid network monitor action: ${action}`);
    }
    try {
      return await this.postLink(args, action as BridgeAction);
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error));
    }
  }

  async handleNetworkEvents(args: Record<string, unknown>): Promise<ToolResponse> {
    try {
      return await this.postLink(args, 'events');
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error));
    }
  }

  async handleNetworkClear(args: Record<string, unknown>): Promise<ToolResponse> {
    try {
      return await this.postLink(args, 'clear');
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error));
    }
  }

  async handleListTabs(args: Record<string, unknown>): Promise<ToolResponse> {
    try {
      return await this.postRaw(args, { cmd: 'get_all_sessions' });
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error));
    }
  }

  async handleExecuteJs(args: Record<string, unknown>): Promise<ToolResponse> {
    try {
      return await this.postRaw(args, {
        cmd: 'execute_js',
        sessionId: args.sessionId ?? args.tabId,
        code: args.code,
        timeout: asNumber(args.timeout, 15),
      });
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error));
    }
  }

  async handleSwitchTab(args: Record<string, unknown>): Promise<ToolResponse> {
    return this.handleExecuteJs({
      ...args,
      sessionId: args.tabId,
      code: JSON.stringify({ cmd: 'tabs', method: 'switch', tabId: args.tabId }),
    });
  }

  async handleOpenUrl(args: Record<string, unknown>): Promise<ToolResponse> {
    const url = asString(args.url, '');
    if (!url) return fail('url is required');
    const code =
      args.tabId === undefined
        ? `window.open(${JSON.stringify(url)}, '_blank')`
        : `window.location.href = ${JSON.stringify(url)}`;
    return this.handleExecuteJs({ ...args, code });
  }

  async handleCdpCommand(args: Record<string, unknown>): Promise<ToolResponse> {
    return this.handleExecuteJs({
      ...args,
      sessionId: args.sessionId ?? args.tabId,
      code: JSON.stringify({
        cmd: 'cdp',
        tabId: args.tabId,
        method: args.method,
        params: args.params ?? {},
      }),
    });
  }

  async handleCdpBatch(args: Record<string, unknown>): Promise<ToolResponse> {
    return this.handleExecuteJs({
      ...args,
      sessionId: args.sessionId ?? args.tabId,
      code: JSON.stringify({ cmd: 'batch', tabId: args.tabId, commands: args.commands ?? [] }),
    });
  }

  async handleGetCookies(args: Record<string, unknown>): Promise<ToolResponse> {
    return this.handleExecuteJs({
      ...args,
      sessionId: args.sessionId ?? args.tabId,
      code: JSON.stringify({ cmd: 'cookies', tabId: args.tabId, url: args.url }),
    });
  }
}
