const proxy = require('./proxy');

function electronFetch() {
  try {
    const electron = require('electron');
    if (electron && typeof electron === 'object' && typeof electron.net?.fetch === 'function') {
      return electron.net.fetch.bind(electron.net);
    }
  } catch (_) {}
  return null;
}

function failureMessage(err) {
  const raw = [err?.message, err?.cause?.message, err?.cause?.code].filter(Boolean).join(' ');
  if (/ERR_PROXY_CONNECTION_FAILED|ECONNREFUSED/.test(raw)) {
    return '系统代理连不上，请确认代理软件正在运行';
  }
  if (/TIMED_OUT|UND_ERR_CONNECT_TIMEOUT|timeout/i.test(raw)) {
    return '连接超时。请确认代理软件正在运行，或在设置里重新检测代理';
  }
  if (/ERR_NAME_NOT_RESOLVED|ENOTFOUND/.test(raw)) return '域名无法解析';
  if (err?.message && err.message !== 'fetch failed') return err.message;
  return raw || '网络请求失败';
}

function routeFailure(err) {
  const raw = [err?.message, err?.cause?.message, err?.cause?.code].filter(Boolean).join(' ');
  return /TIMED_OUT|timeout|ECONNREFUSED|ERR_PROXY|ENOTFOUND|ECONNRESET|fetch failed/i.test(raw);
}

async function request(url, options, attempt = 0) {
  await proxy.ensure(attempt > 0);
  const fetchImpl = electronFetch() || fetch;
  try {
    return await fetchImpl(url, options);
  } catch (err) {
    if (attempt === 0 && routeFailure(err)) return request(url, options, 1);
    throw new Error(failureMessage(err));
  }
}

module.exports = { request, failureMessage };
