const http = require('./http');
const paths = require('./paths');
const settings = require('./settings');
const weights = require('./weights');

const LOCAL_MODEL = 'local/paraphrase-multilingual-MiniLM-L12-v2';
const EMBED_URL = 'https://zenmux.ai/api/v1/embeddings';
const KEY_ERROR = 'API Key 未设置，请在设置页面配置。还没有 Key 可用邀请码 https://zenmux.ai/invite/GBQMC5';

let extractorPromise;

function init() {}

function isLocal(model) {
  return !model || model === LOCAL_MODEL || String(model).startsWith('local/');
}

function asVector(output) {
  const data = output?.data || output;
  const values = Float32Array.from(data);
  if (values.length === 384) return values;
  if (values.length > 384 && values.length % 384 === 0) {
    const tokens = values.length / 384;
    const mean = new Float32Array(384);
    for (let i = 0; i < tokens; i += 1) {
      for (let d = 0; d < 384; d += 1) mean[d] += values[i * 384 + d];
    }
    for (let d = 0; d < 384; d += 1) mean[d] /= tokens;
    return mean;
  }
  const err = new Error(`本地嵌入维度是 ${values.length}，文档向量是 384 维`);
  err.code = 'BAD_DIM';
  throw err;
}

const POOL = { pooling: 'mean', normalize: true, truncation: true, max_length: 128 };

function rowsFromOutput(output, count) {
  const data = output?.data;
  const dim = 384;
  if (!data || data.length !== count * dim) return null;
  const rows = [];
  for (let i = 0; i < count; i += 1) rows.push(Float32Array.from(data.subarray(i * dim, (i + 1) * dim)));
  return rows;
}

async function embedLocal(text) {
  const [vec] = await embedLocalMany([text]);
  return vec;
}

async function embedLocalMany(texts) {
  if (!weights.ready()) {
    const err = new Error('本地查询权重还没下载');
    err.code = 'NO_WEIGHTS';
    throw err;
  }
  const list = texts.map((text) => String(text || ''));
  const extractor = await getExtractor();
  const output = await extractor(list.length === 1 ? list[0] : list, POOL);
  const rows = rowsFromOutput(output, list.length);
  if (rows) return rows;
  if (list.length === 1) return [asVector(output)];
  const single = [];
  for (const text of list) {
    const one = await extractor(text, POOL);
    single.push(asVector(one));
  }
  return single;
}

function getExtractor() {
  if (!extractorPromise) {
    extractorPromise = createExtractor().catch((err) => {
      extractorPromise = null;
      throw err;
    });
  }
  return extractorPromise;
}

async function createExtractor() {
  const { env, pipeline } = await import('@huggingface/transformers');
  env.localModelPath = paths.content('models');
  env.allowLocalModels = true;
  env.allowRemoteModels = false;
  if (env.backends?.onnx?.wasm) env.backends.onnx.wasm.numThreads = 1;
  return pipeline('feature-extraction', 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', {
    dtype: 'q8',
    local_files_only: true,
  });
}

async function embedRemote(inputs, model) {
  const key = settings.getEncrypted('api_key');
  if (!key) {
    const err = new Error(KEY_ERROR);
    err.code = 'NO_KEY';
    throw err;
  }
  const list = (Array.isArray(inputs) ? inputs : [inputs]).map((text) => String(text || '').slice(0, 4000));
  const resp = await http.request(EMBED_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ model, input: list.length === 1 ? list[0] : list }),
  });
  if (!resp.ok) {
    const detail = await resp.text();
    throw new Error(detail.slice(0, 300) || `嵌入请求失败 ${resp.status}`);
  }
  const json = await resp.json();
  const rows = (json.data || []).slice().sort((a, b) => (a.index || 0) - (b.index || 0));
  if (rows.length !== list.length || rows.some((row) => !Array.isArray(row.embedding))) {
    throw new Error('嵌入接口没有返回向量');
  }
  return rows.map((row) => Float32Array.from(row.embedding));
}

async function embedQuery(text, model) {
  if (isLocal(model)) return embedLocal(text);
  const [vec] = await embedRemote([text], model);
  return vec;
}

module.exports = { init, isLocal, embedLocal, embedLocalMany, embedRemote, embedQuery, LOCAL_MODEL, KEY_ERROR };
