import type { DomainManifest, MCPServerContext } from '@server/domains/shared/registry';
import { bindByDepKey, toolLookup } from '@server/domains/shared/registry';
import { liveBrowserControlTools } from '@server/domains/live-browser-control/definitions';
import type { LiveBrowserControlHandlers } from '@server/domains/live-browser-control/handlers';

const DOMAIN = 'live_browser_control' as const;
const DEP_KEY = 'liveBrowserControlHandlers' as const;
type H = LiveBrowserControlHandlers;
const t = toolLookup(liveBrowserControlTools);
const b = (invoke: (h: H, a: Record<string, unknown>) => Promise<unknown>) =>
  bindByDepKey<H>(DEP_KEY, invoke);

async function ensure(ctx: MCPServerContext): Promise<H> {
  const existing = ctx.getDomainInstance<H>(DEP_KEY);
  if (existing) return existing;
  const { LiveBrowserControlHandlers } =
    await import('@server/domains/live-browser-control/handlers');
  const handlers = new LiveBrowserControlHandlers();
  await handlers.startBridgeServers();
  ctx.setDomainInstance(DEP_KEY, handlers);
  return handlers;
}

const manifest = {
  kind: 'domain-manifest',
  version: 1,
  domain: DOMAIN,
  depKey: DEP_KEY,
  profiles: ['workflow', 'full'],
  ensure,
  workflowRule: {
    patterns: [
      /(live browser|real chrome|current chrome|agent-browser|agent_browser)/i,
      /(真实.*Chrome|当前.*浏览器|浏览器控制)/i,
    ],
    priority: 95,
    tools: [
      'live_browser_extension_path',
      'live_browser_status',
      'live_browser_list_tabs',
      'live_browser_execute_js',
      'live_browser_network_monitor',
    ],
    hint: 'Live browser control: use the user current Chrome session through the extension bridge.',
  },
  registrations: [
    {
      tool: t('live_browser_extension_path'),
      domain: DOMAIN,
      bind: b((h, a) => Promise.resolve(h.handleExtensionPath(a))),
    },
    { tool: t('live_browser_status'), domain: DOMAIN, bind: b((h, a) => h.handleStatus(a)) },
    { tool: t('live_browser_list_tabs'), domain: DOMAIN, bind: b((h, a) => h.handleListTabs(a)) },
    { tool: t('live_browser_switch_tab'), domain: DOMAIN, bind: b((h, a) => h.handleSwitchTab(a)) },
    { tool: t('live_browser_open_url'), domain: DOMAIN, bind: b((h, a) => h.handleOpenUrl(a)) },
    { tool: t('live_browser_execute_js'), domain: DOMAIN, bind: b((h, a) => h.handleExecuteJs(a)) },
    {
      tool: t('live_browser_cdp_command'),
      domain: DOMAIN,
      bind: b((h, a) => h.handleCdpCommand(a)),
    },
    { tool: t('live_browser_cdp_batch'), domain: DOMAIN, bind: b((h, a) => h.handleCdpBatch(a)) },
    {
      tool: t('live_browser_get_cookies'),
      domain: DOMAIN,
      bind: b((h, a) => h.handleGetCookies(a)),
    },
    {
      tool: t('live_browser_network_monitor'),
      domain: DOMAIN,
      bind: b((h, a) => h.handleNetworkMonitor(a)),
    },
    {
      tool: t('live_browser_network_events'),
      domain: DOMAIN,
      bind: b((h, a) => h.handleNetworkEvents(a)),
    },
    {
      tool: t('live_browser_network_clear'),
      domain: DOMAIN,
      bind: b((h, a) => h.handleNetworkClear(a)),
    },
  ],
} satisfies DomainManifest<typeof DEP_KEY, H, typeof DOMAIN>;

export default manifest;
