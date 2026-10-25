const settings = require('./settings');
const http = require('./http');

const BASE = 'https://zenmux.ai/api/v1';

function apiKey(override) {
  const key = override || settings.getEncrypted('api_key');
  if (!key) throw new Error('API Key 未设置，请在设置页面配置。还没有 Key 可用邀请码 https://zenmux.ai/invite/GBQMC5');
  return key;
}

function activeModel() {
  return settings.getPlain('active_model', 'anthropic/claude-sonnet-4.6');
}

function buildMessages(system, history, userInput) {
  return [
    { role: 'system', content: system },
    ...history,
    { role: 'user', content: userInput },
  ];
}

async function* stream(messages, model) {
  const key = apiKey();
  const resp = await http.request(`${BASE}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: model || activeModel(),
      messages,
      stream: true,
    }),
  });
  if (!resp.ok) {
    const detail = await resp.text();
    throw new Error(detail.slice(0, 300) || `模型请求失败 ${resp.status}`);
  }
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const data = trimmed.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      let json;
      try { json = JSON.parse(data); } catch (_) { continue; }
      const content = json.choices?.[0]?.delta?.content;
      if (content) yield content;
    }
  }
}

async function complete(messages, model, keyOverride) {
  const key = apiKey(keyOverride);
  const resp = await http.request(`${BASE}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: model || activeModel(),
      messages,
      stream: false,
    }),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(json.error?.message || `模型请求失败 ${resp.status}`);
  return json.choices?.[0]?.message?.content || '';
}

function classifyFailure(resp, json) {
  const message = json.error?.message || `请求失败 ${resp.status}`;
  const type = String(json.error?.type || '');
  const modelError = /model/i.test(message) && /not found|does not exist|unsupported|不存在|无此/i.test(message);
  if (!modelError && (resp.status === 401 || resp.status === 403 || type === 'access_denied' || /api[_ ]?key|permission|unauthorized/i.test(message))) {
    const err = new Error(`API Key 未被接受：${message}`);
    err.status = 400;
    err.code = 'BAD_KEY';
    return err;
  }
  const err = new Error(`模型不可用：${message}`);
  err.status = resp.status >= 500 ? 502 : 400;
  err.code = 'BAD_MODEL';
  return err;
}

async function probe(model, keyOverride) {
  const chosen = model || activeModel();
  const key = apiKey(keyOverride);
  const started = Date.now();
  const resp = await http.request(`${BASE}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: chosen,
      messages: [{ role: 'user', content: '请只回复一个字：好' }],
      max_tokens: 16,
      stream: false,
    }),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) throw classifyFailure(resp, json);
  const reply = String(json.choices?.[0]?.message?.content || '').trim();
  if (!reply) {
    const err = new Error('模型没有返回内容');
    err.status = 502;
    throw err;
  }
  return { model: chosen, reply: reply.slice(0, 200), ms: Date.now() - started };
}

async function testKey(keyOverride, model) {
  try {
    return { key_ok: true, model_ok: true, ...(await probe(model, keyOverride)) };
  } catch (err) {
    if (err.code !== 'BAD_MODEL') throw err;
    return { key_ok: true, model_ok: false, model: model || activeModel(), detail: err.message };
  }
}

async function testModel(model, keyOverride) {
  return probe(model, keyOverride);
}

module.exports = { apiKey, activeModel, buildMessages, stream, complete, testKey, testModel };
