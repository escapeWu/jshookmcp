/* oxlint-disable */
const els = {};
let snapshot = { status: {}, logs: [], history: [] };

function $(id) {
  return document.getElementById(id);
}

function fmtTime(ts) {
  if (!ts) return '-';
  return new Date(ts).toLocaleTimeString();
}

function fmtAge(ts) {
  if (!ts) return '-';
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  return `${Math.floor(min / 60)}h ago`;
}

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function detailText(detail) {
  if (!detail || typeof detail !== 'object') return '';
  const compact = Object.entries(detail)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `${key}=${typeof value === 'object' ? JSON.stringify(value) : value}`)
    .join(' ');
  return compact ? ` ${compact}` : '';
}

function statusBadge(state) {
  const s = state || 'unknown';
  els.dot.className = `dot ${s}`;
  els.summary.textContent = `${s.toUpperCase()} · ${snapshot.status.wsUrl || 'ws://127.0.0.1:18765'}`;
}

function renderStatus() {
  const s = snapshot.status || {};
  statusBadge(s.wsState);
  const rows = [
    ['State', s.wsState || 'unknown'],
    ['WS URL', s.wsUrl || '-'],
    ['Started', `${fmtTime(s.startedAt)} (${fmtAge(s.startedAt)})`],
    ['Last attempt', `${fmtTime(s.lastConnectAttemptAt)} (${fmtAge(s.lastConnectAttemptAt)})`],
    ['Connected', `${fmtTime(s.connectedAt)} (${fmtAge(s.connectedAt)})`],
    ['Disconnected', `${fmtTime(s.disconnectedAt)} (${fmtAge(s.disconnectedAt)})`],
    ['Reconnects', s.reconnects ?? 0],
    ['Tabs', s.lastTabsCount ?? 0],
    ['Tabs updated', `${fmtTime(s.lastTabsUpdateAt)} (${fmtAge(s.lastTabsUpdateAt)})`],
    ['Network monitors', s.networkMonitorCount ?? 0],
    ['Last error', s.lastError || '-'],
  ];
  els.status.innerHTML = rows
    .map(([k, v]) => `<div class="k">${esc(k)}</div><div class="v">${esc(v)}</div>`)
    .join('');
}

function renderHistory() {
  const items = [...(snapshot.history || [])].slice(-80).reverse();
  if (!items.length) {
    els.history.innerHTML = '<div class="empty">No history yet.</div>';
    return;
  }
  els.history.innerHTML = items
    .map(
      (x) =>
        `<div class="item"><span class="time">${esc(fmtTime(x.ts))}</span><span>${esc(x.action)}${esc(detailText(x.detail))}</span></div>`,
    )
    .join('');
}

function renderLogs() {
  const items = [...(snapshot.logs || [])].slice(-120).reverse();
  if (!items.length) {
    els.logs.innerHTML = '<div class="empty">No logs yet.</div>';
    return;
  }
  els.logs.innerHTML = items
    .map(
      (x) =>
        `<div class="item"><span class="time">${esc(fmtTime(x.ts))}</span><span class="level-${esc(x.level)}">${esc(x.level || 'info')}</span> ${esc(x.message)}</div>`,
    )
    .join('');
}

function render() {
  renderStatus();
  renderHistory();
  renderLogs();
}

async function refresh() {
  try {
    const resp = await chrome.runtime.sendMessage({ cmd: 'dashboard_status' });
    if (!resp?.ok) throw new Error(resp?.error || 'dashboard_status failed');
    snapshot = resp.data;
    render();
  } catch (e) {
    snapshot.status = {
      ...(snapshot.status || {}),
      wsState: 'error',
      lastError: e.message || String(e),
    };
    render();
  }
}

async function reconnect() {
  await chrome.runtime.sendMessage({ cmd: 'dashboard_reconnect' }).catch(() => null);
  await refresh();
}

async function clearDashboard() {
  const resp = await chrome.runtime
    .sendMessage({ cmd: 'dashboard_clear' })
    .catch((e) => ({ ok: false, error: e.message }));
  if (resp?.ok) snapshot = resp.data;
  await refresh();
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.cmd !== 'dashboard_update') return;
  if (msg.kind === 'status') snapshot.status = msg.payload;
  if (msg.kind === 'log') snapshot.logs = [...(snapshot.logs || []), msg.payload].slice(-200);
  if (msg.kind === 'history')
    snapshot.history = [...(snapshot.history || []), msg.payload].slice(-120);
  render();
});

document.addEventListener('DOMContentLoaded', () => {
  els.dot = $('dot');
  els.summary = $('summary');
  els.status = $('status');
  els.history = $('history');
  els.logs = $('logs');
  $('refresh').addEventListener('click', refresh);
  $('reconnect').addEventListener('click', reconnect);
  $('clear').addEventListener('click', clearDashboard);
  refresh();
  setInterval(refresh, 2000);
});
