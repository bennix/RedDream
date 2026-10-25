const { execFileSync } = require('child_process');
const nodeNet = require('net');

const PROBE = 'https://zenmux.ai/api/v1/models';
const LOCAL_PORTS = [
  { port: 7890, scheme: 'http' },
  { port: 7897, scheme: 'http' },
  { port: 1087, scheme: 'http' },
  { port: 1080, scheme: 'socks5' },
  { port: 6152, scheme: 'http' },
  { port: 20171, scheme: 'http' },
  { port: 10808, scheme: 'socks5' },
];

let state = null;
let job = null;

function field(text, name) {
  const match = String(text || '').match(new RegExp(`(?:^|\\n)\\s*${name}\\s*:\\s*(\\S+)`, 'm'));
  return match ? match[1] : '';
}

function endpoint(scheme, host, port, source) {
  const address = `${host}:${port}`;
  const rules = scheme === 'socks5'
    ? `socks5://${address}`
    : `http=${address};https=${address}`;
  return { via: 'proxy', scheme, source, address, rules };
}

function parseScutil(text) {
  const found = [];
  const pairs = [
    ['HTTPS', 'http'],
    ['HTTP', 'http'],
    ['SOCKS', 'socks5'],
  ];
  for (const [name, scheme] of pairs) {
    if (field(text, `${name}Enable`) !== '1') continue;
    const host = field(text, `${name}Proxy`);
    const port = Number(field(text, `${name}Port`));
    if (!host || !Number.isInteger(port) || port <= 0) continue;
    found.push(endpoint(scheme, host, port, '系统代理'));
  }
  return found;
}

function readSystemProxy() {
  if (process.platform !== 'darwin') return [];
  try {
    const text = execFileSync('scutil', ['--proxy'], { encoding: 'utf8', timeout: 2000 });
    return parseScutil(text);
  } catch (_) {
    return [];
  }
}

function readEnv() {
  const found = [];
  for (const name of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy']) {
    const value = process.env[name];
    if (!value) continue;
    try {
      const url = new URL(value);
      const scheme = url.protocol.startsWith('socks') ? 'socks5' : 'http';
      const port = Number(url.port || (scheme === 'socks5' ? 1080 : 80));
      if (url.hostname && port) found.push(endpoint(scheme, url.hostname, port, '环境变量'));
    } catch (_) {}
  }
  return found;
}

function dedupe(list) {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (seen.has(item.address)) continue;
    seen.add(item.address);
    out.push(item);
  }
  return out;
}

function directChoice() {
  return { via: 'direct', scheme: '', source: '直连', address: '', rules: '' };
}

function electronApp() {
  try {
    const electron = require('electron');
    if (electron && typeof electron === 'object' && electron.session && electron.net?.fetch) return electron;
  } catch (_) {}
  return null;
}

async function apply(choice) {
  const electron = electronApp();
  if (!electron) return;
  const session = electron.session.defaultSession;
  if (choice.via === 'direct') await session.setProxy({ mode: 'direct' });
  else {
    await session.setProxy({
      mode: 'fixed_servers',
      proxyRules: choice.rules,
      proxyBypassRules: 'localhost,127.0.0.1,::1,<local>',
    });
  }
  if (typeof session.closeAllConnections === 'function') await session.closeAllConnections();
}

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = nodeNet.connect({ host: '127.0.0.1', port, timeout: 300 });
    const finish = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

async function localCandidates(used) {
  const found = [];
  for (const item of LOCAL_PORTS) {
    const address = `127.0.0.1:${item.port}`;
    if (used.has(address)) continue;
    if (!(await portOpen(item.port))) continue;
    found.push(endpoint(item.scheme, '127.0.0.1', item.port, '本地端口'));
  }
  return found;
}

async function reachable() {
  const electron = electronApp();
  const fetchImpl = electron ? electron.net.fetch.bind(electron.net) : fetch;
  const resp = await fetchImpl(PROBE, { method: 'GET', signal: AbortSignal.timeout(3500) });
  await resp.body?.cancel?.().catch(() => {});
  return resp.status > 0;
}

async function tryChoice(choice) {
  try {
    await apply(choice);
    return await reachable();
  } catch (_) {
    return false;
  }
}

function describe(choice) {
  if (choice.via === 'direct') return { ok: true, ...choice, message: '网络正常，直接连接 ZenMux' };
  return { ok: true, ...choice, message: `已自动使用${choice.source} ${choice.address}` };
}

async function detect() {
  const preferred = dedupe([...readSystemProxy(), ...readEnv()]);
  for (const choice of preferred) {
    if (await tryChoice(choice)) return describe(choice);
  }
  const direct = directChoice();
  if (await tryChoice(direct)) return describe(direct);
  const used = new Set(preferred.map((item) => item.address));
  for (const choice of await localCandidates(used)) {
    if (await tryChoice(choice)) return describe(choice);
  }
  const electron = electronApp();
  if (electron) {
    try { await electron.session.defaultSession.setProxy({ mode: 'system' }); } catch (_) {}
  }
  return {
    ok: false,
    via: 'direct',
    source: '',
    address: '',
    rules: '',
    message: '没有检测到可用代理，ZenMux 暂时连不上',
  };
}

function ensure(force = false) {
  if (force) state = null;
  if (state) return Promise.resolve(state);
  if (!job) {
    job = detect()
      .then((next) => {
        state = next;
        return next;
      })
      .finally(() => {
        job = null;
      });
  }
  return job;
}

module.exports = { parseScutil, ensure, describe };
