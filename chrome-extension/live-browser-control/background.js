/* oxlint-disable */
// background.js - YuzuLink browser familiar
const DASHBOARD_MAX_LOGS = 200;
const DASHBOARD_MAX_HISTORY = 120;
const dashboardState = {
  startedAt: Date.now(),
  wsUrl: 'ws://127.0.0.1:18765',
  wsState: 'initializing',
  lastConnectAttemptAt: null,
  connectedAt: null,
  disconnectedAt: null,
  reconnects: 0,
  lastError: null,
  lastTabsCount: 0,
  lastTabsUpdateAt: null,
  logs: [],
  history: [],
};

function wsStateName(state) {
  if (state === WebSocket.CONNECTING) return 'connecting';
  if (state === WebSocket.OPEN) return 'connected';
  if (state === WebSocket.CLOSING) return 'closing';
  if (state === WebSocket.CLOSED) return 'closed';
  return dashboardState.wsState || 'unknown';
}

function safeStringify(value) {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.stack || value.message;
  try {
    return JSON.stringify(value);
  } catch (_) {
    return String(value);
  }
}

function trimRing(list, max) {
  if (list.length > max) list.splice(0, list.length - max);
}

function dashboardBroadcast(kind, payload) {
  chrome.runtime.sendMessage({ cmd: 'dashboard_update', kind, payload }).catch(() => {});
}

function dashboardLog(level, ...args) {
  const entry = {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    ts: Date.now(),
    level,
    message: args.map(safeStringify).join(' '),
  };
  dashboardState.logs.push(entry);
  trimRing(dashboardState.logs, DASHBOARD_MAX_LOGS);
  dashboardBroadcast('log', entry);
}

function dashboardHistory(action, detail = {}) {
  const entry = {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    ts: Date.now(),
    action,
    detail,
  };
  dashboardState.history.push(entry);
  trimRing(dashboardState.history, DASHBOARD_MAX_HISTORY);
  dashboardBroadcast('history', entry);
}

function dashboardSetStatus(patch) {
  Object.assign(dashboardState, patch);
  dashboardBroadcast('status', dashboardSnapshot().status);
}

function dashboardSnapshot() {
  const runtimeWsState = ws ? wsStateName(ws.readyState) : dashboardState.wsState;
  return {
    status: {
      startedAt: dashboardState.startedAt,
      wsUrl: dashboardState.wsUrl,
      wsState: runtimeWsState,
      lastConnectAttemptAt: dashboardState.lastConnectAttemptAt,
      connectedAt: dashboardState.connectedAt,
      disconnectedAt: dashboardState.disconnectedAt,
      reconnects: dashboardState.reconnects,
      lastError: dashboardState.lastError,
      lastTabsCount: dashboardState.lastTabsCount,
      lastTabsUpdateAt: dashboardState.lastTabsUpdateAt,
      networkMonitorCount: networkMonitors?.size ?? 0,
    },
    logs: [...dashboardState.logs],
    history: [...dashboardState.history],
  };
}

const originalConsole = {
  log: console.log.bind(console),
  warn: console.warn.bind(console),
  error: console.error.bind(console),
};
console.log = (...args) => {
  originalConsole.log(...args);
  dashboardLog('info', ...args);
};
console.warn = (...args) => {
  originalConsole.warn(...args);
  dashboardLog('warn', ...args);
};
console.error = (...args) => {
  originalConsole.error(...args);
  dashboardLog('error', ...args);
};

chrome.runtime.onInstalled.addListener(() => {
  console.log('YuzuLink installed');
  // Strip CSP headers to allow eval/inline scripts
  chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [9999],
    addRules: [
      {
        id: 9999,
        priority: 1,
        action: {
          type: 'modifyHeaders',
          responseHeaders: [
            { header: 'content-security-policy', operation: 'remove' },
            { header: 'content-security-policy-report-only', operation: 'remove' },
          ],
        },
        condition: { urlFilter: '*', resourceTypes: ['main_frame', 'sub_frame'] },
      },
    ],
  });
});

async function handleExtMessage(msg, sender) {
  if (msg.cmd === 'dashboard_status') return { ok: true, data: dashboardSnapshot() };
  if (msg.cmd === 'dashboard_clear') {
    dashboardState.logs = [];
    dashboardState.history = [];
    dashboardSetStatus({ lastError: null });
    dashboardHistory('dashboard.clear');
    return { ok: true, data: dashboardSnapshot() };
  }
  if (msg.cmd === 'dashboard_reconnect') {
    dashboardHistory('dashboard.reconnect');
    try {
      if (ws) ws.close();
    } catch (_) {}
    ws = null;
    connectWS();
    return { ok: true, data: dashboardSnapshot() };
  }
  dashboardHistory('runtime.message', { cmd: msg.cmd, tabId: msg.tabId ?? sender.tab?.id ?? null });
  if (msg.cmd === 'cookies') return await handleCookies(msg, sender);
  if (msg.cmd === 'cdp') return await handleCDP(msg, sender);
  if (msg.cmd === 'network_monitor') return await handleNetworkMonitor(msg, sender);
  if (msg.cmd === 'batch') return await handleBatch(msg, sender);
  if (msg.cmd === 'tabs') {
    try {
      if (msg.method === 'switch') {
        const tab = await chrome.tabs.update(msg.tabId, { active: true });
        await chrome.windows.update(tab.windowId, { focused: true });
        return { ok: true };
      } else {
        const tabs = (await chrome.tabs.query({})).filter((t) => isScriptable(t.url));
        const data = tabs.map((t) => ({
          id: t.id,
          url: t.url,
          title: t.title,
          active: t.active,
          windowId: t.windowId,
        }));
        return { ok: true, data };
      }
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }
  if (msg.cmd === 'management') {
    try {
      if (msg.method === 'list') {
        const all = await chrome.management.getAll();
        return {
          ok: true,
          data: all.map((e) => ({
            id: e.id,
            name: e.name,
            enabled: e.enabled,
            type: e.type,
            version: e.version,
          })),
        };
      }
      if (msg.method === 'reload') {
        chrome.alarms.create('tmwd-self-reload', { when: Date.now() + 200 });
        return { ok: true };
      }
      if (msg.method === 'disable') {
        await chrome.management.setEnabled(msg.extId, false);
        return { ok: true };
      }
      if (msg.method === 'enable') {
        await chrome.management.setEnabled(msg.extId, true);
        return { ok: true };
      }
      return { ok: false, error: 'Unknown method: ' + msg.method };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }
  return { ok: false, error: 'Unknown cmd: ' + msg.cmd };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  handleExtMessage(msg, sender).then(sendResponse);
  return true;
});

async function handleCookies(msg, sender) {
  try {
    let url = msg.url || sender.tab?.url;
    if (!url && msg.tabId) {
      const tab = await chrome.tabs.get(msg.tabId);
      url = tab.url;
    }
    if (!url || !/^https?:\/\//.test(url)) {
      return { ok: false, error: 'No valid http/https tab URL for cookies: ' + (url || 'empty') };
    }
    const originMatch = url.match(/^https?:\/\/[^\/]+/);
    if (!originMatch) {
      return { ok: false, error: 'Cannot parse origin from URL: ' + url };
    }
    const origin = originMatch[0];
    const all = await chrome.cookies.getAll({ url });
    const part = await chrome.cookies
      .getAll({ url, partitionKey: { topLevelSite: origin } })
      .catch(() => []);
    const merged = [...all];
    for (const c of part) {
      if (!merged.some((x) => x.name === c.name && x.domain === c.domain)) merged.push(c);
    }
    return { ok: true, data: merged };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

async function handleBatch(msg, sender) {
  const R = [];
  let attached = null;
  const resolve$N = (params) =>
    JSON.parse(
      JSON.stringify(params || {}).replace(/"\$(\d+)\.([^"]+)"/g, (_, i, path) => {
        let v = R[+i];
        for (const k of path.split('.')) v = v[k];
        return JSON.stringify(v);
      }),
    );
  try {
    for (const c of msg.commands) {
      if (c.tabId === undefined && msg.tabId !== undefined) c.tabId = msg.tabId;
      if (c.cmd === 'cookies') {
        R.push(await handleCookies(c, sender));
      } else if (c.cmd === 'tabs') {
        const tabs = (await chrome.tabs.query({})).filter((t) => isScriptable(t.url));
        R.push({
          ok: true,
          data: tabs.map((t) => ({
            id: t.id,
            url: t.url,
            title: t.title,
            active: t.active,
            windowId: t.windowId,
          })),
        });
      } else if (c.cmd === 'cdp') {
        const tabId = c.tabId || msg.tabId || sender.tab?.id;
        if (attached !== tabId) {
          if (attached && !isNetworkMonitorActive(attached)) {
            await chrome.debugger.detach({ tabId: attached });
            attached = null;
          }
          if (!isNetworkMonitorActive(tabId)) await chrome.debugger.attach({ tabId }, '1.3');
          attached = tabId;
        }
        R.push(await chrome.debugger.sendCommand({ tabId }, c.method, resolve$N(c.params)));
      } else {
        R.push({ ok: false, error: 'unknown cmd: ' + c.cmd });
      }
    }
    if (attached && !isNetworkMonitorActive(attached))
      await chrome.debugger.detach({ tabId: attached });
    return { ok: true, results: R };
  } catch (e) {
    if (attached && !isNetworkMonitorActive(attached))
      try {
        await chrome.debugger.detach({ tabId: attached });
      } catch (_) {}
    return { ok: false, error: e.message, results: R };
  }
}

async function handleCDP(msg, sender) {
  const tabId = msg.tabId || sender.tab?.id;
  if (!tabId) return { ok: false, error: 'no tabId' };
  const persistent = isNetworkMonitorActive(tabId);
  try {
    if (!persistent) await chrome.debugger.attach({ tabId }, '1.3');
    const result = await chrome.debugger.sendCommand({ tabId }, msg.method, msg.params || {});
    if (!persistent) await chrome.debugger.detach({ tabId });
    return { ok: true, data: result };
  } catch (e) {
    if (!persistent)
      try {
        await chrome.debugger.detach({ tabId });
      } catch (_) {}
    return { ok: false, error: e.message };
  }
}

// --- Persistent CDP Network monitor ---
const networkMonitors = new Map();

function isNetworkMonitorActive(tabId) {
  return networkMonitors.has(Number(tabId));
}

function sendNetworkEvent(tabId, event, params, extra = {}) {
  dashboardHistory('network.event', { tabId: Number(tabId), event });
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(
      JSON.stringify({
        type: 'network_event',
        tabId: Number(tabId),
        event,
        params: params || {},
        timestamp: Date.now() / 1000,
        ...extra,
      }),
    );
  } catch (e) {
    console.warn('[YuzuLink-NET] failed to send event', e);
  }
}

async function startNetworkMonitor(tabId, options = {}) {
  tabId = Number(tabId);
  if (!tabId) throw new Error('tabId is required');
  if (networkMonitors.has(tabId)) {
    const existing = networkMonitors.get(tabId);
    Object.assign(existing, options, { active: true });
    return { started: false, alreadyActive: true, tabId, options: existing };
  }
  await chrome.debugger.attach({ tabId }, '1.3');
  await chrome.debugger.sendCommand({ tabId }, 'Network.enable', {
    maxTotalBufferSize: options.maxTotalBufferSize || 100000000,
    maxResourceBufferSize: options.maxResourceBufferSize || 10000000,
    maxPostDataSize: options.maxPostDataSize || 1048576,
  });
  await chrome.debugger.sendCommand({ tabId }, 'Page.enable', {}).catch(() => {});
  networkMonitors.set(tabId, {
    active: true,
    captureBodies: options.captureBodies !== false,
    maxBodyChars: options.maxBodyChars || 200000,
    startedAt: Date.now(),
  });
  return { started: true, tabId, options: networkMonitors.get(tabId) };
}

async function stopNetworkMonitor(tabId) {
  tabId = Number(tabId);
  if (!networkMonitors.has(tabId)) return { stopped: false, tabId };
  networkMonitors.delete(tabId);
  try {
    await chrome.debugger.sendCommand({ tabId }, 'Network.disable', {});
  } catch (_) {}
  try {
    await chrome.debugger.detach({ tabId });
  } catch (_) {}
  return { stopped: true, tabId };
}

async function handleNetworkMonitor(msg, sender) {
  const tabId = msg.tabId || sender.tab?.id;
  try {
    if (msg.action === 'start') {
      const data = await startNetworkMonitor(tabId, {
        captureBodies: msg.captureBodies !== false,
        maxBodyChars: msg.maxBodyChars || 200000,
        maxTotalBufferSize: msg.maxTotalBufferSize,
        maxResourceBufferSize: msg.maxResourceBufferSize,
        maxPostDataSize: msg.maxPostDataSize,
      });
      return { ok: true, data };
    }
    if (msg.action === 'stop') {
      return { ok: true, data: await stopNetworkMonitor(tabId) };
    }
    if (msg.action === 'status') {
      return {
        ok: true,
        data: {
          monitors: Array.from(networkMonitors.entries()).map(([id, v]) => ({ tabId: id, ...v })),
        },
      };
    }
    return { ok: false, error: 'unknown network_monitor action: ' + msg.action };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

chrome.debugger.onEvent.addListener(async (source, method, params) => {
  const tabId = Number(source.tabId);
  const monitor = networkMonitors.get(tabId);
  if (!monitor) return;
  if (!method.startsWith('Network.')) return;
  sendNetworkEvent(tabId, method, params);
  if (method === 'Network.loadingFinished' && monitor.captureBodies && params?.requestId) {
    try {
      const body = await chrome.debugger.sendCommand({ tabId }, 'Network.getResponseBody', {
        requestId: params.requestId,
      });
      let text = body.body || '';
      const truncated = typeof text === 'string' && text.length > monitor.maxBodyChars;
      if (truncated) text = text.slice(0, monitor.maxBodyChars);
      sendNetworkEvent(tabId, 'Network.responseBody', params, {
        body: text,
        base64Encoded: !!body.base64Encoded,
        truncated,
      });
    } catch (e) {
      sendNetworkEvent(tabId, 'Network.responseBody', params, { bodyError: e.message });
    }
  }
});

chrome.debugger.onDetach.addListener((source, reason) => {
  const tabId = Number(source.tabId);
  if (networkMonitors.has(tabId)) {
    networkMonitors.delete(tabId);
    sendNetworkEvent(tabId, 'Debugger.detached', { reason });
  }
});
// Filter out chrome:// and other internal tabs that can't be scripted
const isScriptable = (url) => url && /^https?:/.test(url);

// --- Shared page/CDP script builder core ---
function buildExecScript(code, errorHandler) {
  return `(async () => {
    function smartProcessResult(result) {
      if (result === null || result === undefined || typeof result !== 'object') return result;
      try { if (result.window === result && result.document) return '[Window: ' + (result.location?.href || 'about:blank') + ']'; } catch(_){}
      if (typeof jQuery !== 'undefined' && result instanceof jQuery) {
        const elements = []; for (let i = 0; i < result.length; i++) { if (result[i] && result[i].nodeType === 1) elements.push(result[i].outerHTML); } return elements;
      }
      if (result instanceof NodeList || result instanceof HTMLCollection) {
        const elements = []; for (let i = 0; i < result.length; i++) { if (result[i] && result[i].nodeType === 1) elements.push(result[i].outerHTML); } return elements;
      }
      if (result.nodeType === 1) return result.outerHTML;
      if (!Array.isArray(result) && typeof result === 'object' && 'length' in result && typeof result.length === 'number') {
        const firstElement = result[0];
        if (firstElement && firstElement.nodeType === 1) {
          const elements = []; const length = Math.min(result.length, 100);
          for (let i = 0; i < length; i++) { const elem = result[i]; if (elem && elem.nodeType === 1) elements.push(elem.outerHTML); } return elements;
        }
      }
      try { return JSON.parse(JSON.stringify(result, function(key, value) { if (typeof value === 'object' && value !== null) { if (value.nodeType === 1) return value.outerHTML; if (value === window || value === document) return '[Object]'; try { if (value.window === value && value.document) return '[Window]'; } catch(_){} } return value; })); } catch (e) { return '[无法序列化: ' + e.message + ']'; }
    }
    try {
      const jsCode = ${JSON.stringify(code)}.trim();
      const lines = jsCode.split(/\\r?\\n/).filter(l => l.trim());
      const lastLine = lines.length > 0 ? lines[lines.length - 1].trim() : '';
      const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
      let r;
      function _air(c) { const ls = c.split(/\\r?\\n/); let i = ls.length - 1; while (i >= 0 && !ls[i].trim()) i--; if (i < 0) return c; const t = ls[i].trim(); if (/^(return |return;|return$|let |const |var |if |if\\(|for |for\\(|while |while\\(|switch|try |throw |class |function |async |import |export |\\/\\/|})/.test(t)) return c; ls[i] = ls[i].match(/^(\\s*)/)[1] + 'return ' + t; return ls.join('\\n'); }
      if (lastLine.startsWith('return')) {
        r = await (new AsyncFunction(jsCode))();
      } else {
        try { r = eval(jsCode); if (r instanceof Promise) r = await r; } catch (e) {
          if (e instanceof SyntaxError && (/return/i.test(e.message) || /await/i.test(e.message))) { r = await (new AsyncFunction(_air(jsCode)))(); } else throw e;
        }
      }
      return { ok: true, data: smartProcessResult(r) };
    } catch (e) {
      ${errorHandler}
    }
  })()`;
}

function buildPageScript(code) {
  return buildExecScript(
    code,
    `
      const errMsg = e.message || String(e);
      return { ok: false, error: { name: e.name || 'Error', message: errMsg, stack: e.stack || '' },
        csp: errMsg.includes('Refused to evaluate') || errMsg.includes('unsafe-eval') || errMsg.includes('Content Security Policy') };
  `,
  );
}

function buildCdpScript(code) {
  return buildExecScript(
    code,
    `
      return { ok: false, error: { name: e.name || 'Error', message: e.message || String(e), stack: e.stack || '' } };
  `,
  );
}

// --- WebSocket Client for TMWebDriver ---
let ws = null;
const WS_URL = 'ws://127.0.0.1:18765';

function scheduleProbe() {
  // Use chrome.alarms to survive MV3 service worker suspension
  chrome.alarms.create('tmwd-ws-probe', { delayInMinutes: 0.083 }); // ~5s
}

function scheduleKeepalive() {
  // Keep SW alive while WS is connected (~25s, under 30s SW timeout)
  chrome.alarms.create('tmwd-ws-keepalive', { delayInMinutes: 0.4 }); // ~24s
}

async function isServerAlive() {
  try {
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 2000);
    await fetch('http://127.0.0.1:18765', { signal: ctrl.signal });
    return true; // Got HTTP response → port is listening
  } catch (e) {
    return false; // Network error (connection refused) or timeout → server not alive
  }
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'tmwd-self-reload') {
    chrome.runtime.reload();
    return;
  }
  if (alarm.name === 'tmwd-ws-keepalive') {
    // Keepalive: ping to keep SW alive + detect dead connections
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send('{"type":"ping"}');
      } catch (_) {}
      scheduleKeepalive();
    } else {
      // Connection lost, switch to probe mode
      ws = null;
      scheduleProbe();
    }
  }
  if (alarm.name === 'tmwd-ws-probe') {
    if (ws && ws.readyState <= 1) return; // Already connected/connecting
    if (await isServerAlive()) {
      console.log('[YuzuLink-WS] Server detected, connecting...');
      connectWS();
    } else {
      scheduleProbe(); // Server not up, keep probing
    }
  }
});

async function handleWsExec(data) {
  const tabId = data.tabId;
  dashboardHistory('ws.exec', { id: data.id, tabId });
  console.log('[YuzuLink-WS] Exec request', data.id, 'on tab', tabId);
  ws.send(JSON.stringify({ type: 'ack', id: data.id }));
  if (!tabId) {
    ws.send(JSON.stringify({ type: 'error', id: data.id, error: 'No tabId provided' }));
    return;
  }
  // Use onCreated listener to reliably capture new tabs (avoids race condition with query-diff)
  const newTabIds = new Set();
  const onCreated = (tab) => {
    newTabIds.add(tab.id);
  };
  chrome.tabs.onCreated.addListener(onCreated);
  try {
    let res;
    try {
      const result = await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func: async (s) => await eval(s),
        args: [buildPageScript(data.code)],
      });
      res = result[0]?.result;
      if (res === null || res === undefined) {
        console.log('[YuzuLink-WS] executeScript returned null/undefined, treating as CSP issue');
        res = {
          ok: false,
          error: {
            name: 'Error',
            message: 'executeScript returned null (possible CSP or context issue)',
            stack: '',
          },
          csp: true,
        };
      }
    } catch (e) {
      console.log('[YuzuLink-WS] scripting.executeScript failed:', e.message);
      res = {
        ok: false,
        error: { name: e.name || 'Error', message: e.message || String(e), stack: e.stack || '' },
        csp: true,
      };
    }
    // CDP fallback for CSP-restricted pages
    if (res && !res.ok && res.csp) {
      console.log('[YuzuLink-WS] CDP fallback for tab', tabId);
      const wrappedCode = buildCdpScript(data.code);
      try {
        await chrome.debugger.attach({ tabId }, '1.3');
        const cdpRes = await chrome.debugger.sendCommand({ tabId }, 'Runtime.evaluate', {
          expression: wrappedCode,
          awaitPromise: true,
          returnByValue: true,
        });
        await chrome.debugger.detach({ tabId });
        if (cdpRes.exceptionDetails) {
          const desc = cdpRes.exceptionDetails.exception?.description || 'CDP Error';
          res = { ok: false, error: { name: 'Error', message: desc, stack: desc } };
        } else {
          res = cdpRes.result.value;
        }
      } catch (cdpErr) {
        try {
          await chrome.debugger.detach({ tabId });
        } catch (_) {}
        res = {
          ok: false,
          error: { name: 'Error', message: 'CDP fallback failed: ' + cdpErr.message, stack: '' },
        };
      }
    }
    // Grace period for async tab creation (e.g. link click with target=_blank)
    if (newTabIds.size === 0) await new Promise((r) => setTimeout(r, 200));
    chrome.tabs.onCreated.removeListener(onCreated);
    // Get full info for captured new tabs
    const newTabs = [];
    for (const id of newTabIds) {
      try {
        const t = await chrome.tabs.get(id);
        newTabs.push({ id: t.id, url: t.url, title: t.title });
      } catch (_) {}
    }
    if (res?.ok) {
      dashboardHistory('ws.exec.result', { id: data.id, tabId, ok: true, newTabs: newTabs.length });
      ws.send(JSON.stringify({ type: 'result', id: data.id, result: res.data, newTabs }));
    } else {
      dashboardHistory('ws.exec.result', {
        id: data.id,
        tabId,
        ok: false,
        newTabs: newTabs.length,
      });
      console.log(res);
      ws.send(
        JSON.stringify({
          type: 'error',
          id: data.id,
          error: res?.error || 'Unknown error',
          newTabs,
        }),
      );
    }
  } catch (e) {
    ws.send(
      JSON.stringify({
        type: 'error',
        id: data.id,
        error: { name: e.name || 'Error', message: e.message || String(e), stack: e.stack || '' },
      }),
    );
  } finally {
    chrome.tabs.onCreated.removeListener(onCreated);
  }
}

function connectWS() {
  if (ws && ws.readyState <= 1) return; // CONNECTING or OPEN
  ws = null;
  dashboardSetStatus({ wsState: 'connecting', lastConnectAttemptAt: Date.now(), wsUrl: WS_URL });
  dashboardHistory('ws.connect_attempt', { url: WS_URL });
  console.log('[YuzuLink-WS] Connecting to', WS_URL);
  try {
    ws = new WebSocket(WS_URL);
  } catch (e) {
    console.error('[YuzuLink-WS] Constructor error:', e);
    dashboardSetStatus({ wsState: 'error', lastError: e.message || String(e) });
    ws = null;
    scheduleProbe();
    return;
  }
  ws.onopen = async () => {
    dashboardSetStatus({ wsState: 'connected', connectedAt: Date.now(), lastError: null });
    dashboardHistory('ws.connected', { url: WS_URL });
    console.log('[YuzuLink-WS] Connected!');
    scheduleKeepalive(); // Keep SW alive while connected
    const tabs = (await chrome.tabs.query({})).filter((t) => isScriptable(t.url));
    ws.send(
      JSON.stringify({
        type: 'ext_ready',
        tabs: tabs.map((t) => ({ id: t.id, url: t.url, title: t.title })),
      }),
    );
    dashboardSetStatus({ lastTabsCount: tabs.length, lastTabsUpdateAt: Date.now() });
    dashboardHistory('tabs.ext_ready', { count: tabs.length });
    console.log('[YuzuLink-WS] Sent ext_ready with', tabs.length, 'tabs');
  };
  ws.onmessage = async (event) => {
    try {
      const data = JSON.parse(event.data);
      if (data.id && data.code) {
        let code = data.code;
        // If code is a JSON string representing an object, parse it
        if (typeof code === 'string') {
          try {
            const p = JSON.parse(code);
            if (p && typeof p === 'object') code = p;
          } catch (_) {}
        }
        if (typeof code === 'object' && code !== null && code.cmd) {
          // Custom protocol message → route to handleExtMessage
          if (code.tabId === undefined && data.tabId !== undefined) code.tabId = data.tabId;
          const res = await handleExtMessage(code, {});
          ws.send(
            JSON.stringify({
              type: res.ok ? 'result' : 'error',
              id: data.id,
              result: res.data ?? res.results ?? res,
              error: res.error,
            }),
          );
        } else if (typeof code === 'string') {
          // Plain JS code
          await handleWsExec(data);
        } else if (typeof code === 'object' && code !== null) {
          // Object without cmd → legacy extension message
          const msg =
            code.tabId === undefined && data.tabId !== undefined
              ? { ...code, tabId: data.tabId }
              : code;
          const res = await handleExtMessage(msg, {});
          ws.send(
            JSON.stringify({
              type: res.ok ? 'result' : 'error',
              id: data.id,
              result: res.data ?? res.results ?? res,
              error: res.error,
            }),
          );
        }
      }
    } catch (e) {
      dashboardSetStatus({ lastError: e.message || String(e) });
      console.error('[YuzuLink-WS] message parse error', e);
    }
  };
  ws.onclose = () => {
    dashboardSetStatus({
      wsState: 'disconnected',
      disconnectedAt: Date.now(),
      reconnects: dashboardState.reconnects + 1,
    });
    dashboardHistory('ws.disconnected');
    console.log('[YuzuLink-WS] Disconnected');
    ws = null;
    scheduleProbe();
  };
  ws.onerror = (e) => {
    dashboardSetStatus({ wsState: 'error', lastError: safeStringify(e) });
    dashboardHistory('ws.error', { error: safeStringify(e) });
    console.error('[YuzuLink-WS] Error:', e);
    // onclose will fire after this, which triggers reconnect
  };
}

// Initial connect + wake-up hooks
connectWS();
chrome.runtime.onStartup.addListener(() => connectWS());
chrome.runtime.onInstalled.addListener(() => connectWS());

// Sync tab list on changes
async function sendTabsUpdate() {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  const tabs = (await chrome.tabs.query({})).filter(
    (t) => isScriptable(t.url) && !/streamlit/i.test(t.title),
  );
  dashboardSetStatus({ lastTabsCount: tabs.length, lastTabsUpdateAt: Date.now() });
  dashboardHistory('tabs.update', { count: tabs.length });
  ws.send(
    JSON.stringify({
      type: 'tabs_update',
      tabs: tabs.map((t) => ({ id: t.id, url: t.url, title: t.title })),
    }),
  );
}
chrome.tabs.onUpdated.addListener((_, changeInfo) => {
  if (changeInfo.status === 'complete') sendTabsUpdate();
});
chrome.tabs.onRemoved.addListener(() => sendTabsUpdate());
chrome.tabs.onCreated.addListener(() => sendTabsUpdate());
