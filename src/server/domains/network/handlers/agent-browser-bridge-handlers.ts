import { R } from '@server/domains/shared/ResponseBuilder';
import type { ToolResponse } from '@server/types';

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export class AgentBrowserBridgeHandlers {
  private bridgeUrl(args: Record<string, unknown>): string {
    return asString(
      args.bridgeUrl,
      process.env.AGENT_BROWSER_BRIDGE_URL || 'http://127.0.0.1:18766',
    ).replace(/\/+$/, '');
  }

  private async postLink(args: Record<string, unknown>): Promise<unknown> {
    const action = asString(args.action, 'status');
    const payload: Record<string, unknown> = {
      cmd: 'network_monitor',
      action,
    };
    if (args.tabId !== undefined) payload.tabId = args.tabId;
    if (args.sessionId !== undefined) payload.sessionId = args.sessionId;
    if (args.captureBodies !== undefined) payload.captureBodies = asBool(args.captureBodies, true);
    if (args.maxBodyChars !== undefined) payload.maxBodyChars = asNumber(args.maxBodyChars, 200000);
    if (args.limit !== undefined) payload.limit = asNumber(args.limit, 1000);
    if (args.event !== undefined) payload.event = args.event;
    if (args.urlPattern !== undefined) payload.urlPattern = args.urlPattern;

    const res = await fetch(`${this.bridgeUrl(args)}/link`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(`agent-browser bridge HTTP ${res.status}: ${await res.text()}`);
    }
    const data = (await res.json()) as { r?: unknown };
    return data.r ?? data;
  }

  async handleAgentBrowserBridge(args: Record<string, unknown>): Promise<ToolResponse> {
    try {
      const action = asString(args.action, 'status');
      if (!['start', 'stop', 'status', 'events', 'clear'].includes(action)) {
        return R.fail(`Invalid action: ${action}`).json();
      }
      const result = await this.postLink({ ...args, action });
      return R.ok()
        .merge(result as Record<string, unknown>)
        .json();
    } catch (error) {
      return R.fail(error instanceof Error ? error.message : String(error)).json();
    }
  }
}
