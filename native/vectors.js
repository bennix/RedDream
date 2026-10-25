const fs = require('fs');
const path = require('path');
const paths = require('./paths');
const embed = require('./embed');

const jobs = new Map();

function init() {
  embed.init();
}

const NATIVE_MODEL = embed.LOCAL_MODEL;

async function ensureNative(docs) {
  const existing = readCache(NATIVE_MODEL);
  const ids = docs.map((doc) => String(doc.id));
  if (existing && existing.dim === 384 && existing.ids.length === ids.length
    && existing.ids.every((id, i) => id === ids[i])) return existing;
  const dim = 384;
  const matrix = new Float32Array(ids.length * dim);
  for (let i = 0; i < docs.length; i += 8) {
    const batch = docs.slice(i, i + 8);
    const vectors = await embed.embedLocalMany(batch.map((doc) => doc.text));
    vectors.forEach((vec, idx) => matrix.set(vec, (i + idx) * dim));
  }
  writeCache(NATIVE_MODEL, ids, dim, matrix);
  return readCache(NATIVE_MODEL);
}

function normalize(vec) {
  let norm = 0;
  for (let i = 0; i < vec.length; i += 1) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm) || 1;
  const out = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i += 1) out[i] = vec[i] / norm;
  return out;
}

function rank(query, ids, matrix, dim, stride, offset, topK) {
  const q = normalize(query);
  const scored = [];
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i];
    if (!id) continue;
    const base = i * stride + offset;
    if (base + dim > matrix.length) continue;
    let dot = 0;
    let norm = 0;
    for (let d = 0; d < dim; d += 1) {
      const value = matrix[base + d];
      dot += q[d] * value;
      norm += value * value;
    }
    scored.push({ id: String(id), score: dot / (Math.sqrt(norm) || 1) });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

function toDocs(scored, docs) {
  const byId = new Map(docs.map((doc) => [String(doc.id), doc]));
  return scored.map((item) => {
    const doc = byId.get(item.id);
    if (!doc) return null;
    return {
      id: doc.id,
      text: doc.text,
      source: doc.source || '',
      chapter: doc.chapter || '',
      chapter_title: doc.chapter_title || '',
      file: doc.file || '',
      distance: item.score,
    };
  }).filter(Boolean);
}

async function searchLocal(docs, query, topK) {
  const native = await ensureNative(docs);
  const vec = await embed.embedLocal(query);
  if (vec.length !== native.dim) return [];
  return toDocs(rank(vec, native.ids, native.floats, native.dim, native.dim, 0, topK), docs);
}

function cacheFiles(model, dir) {
  const safe = String(model).replace(/[^\w.+-]+/g, '_').slice(0, 120);
  return { dir, meta: path.join(dir, `${safe}.json`), data: path.join(dir, `${safe}.f32`) };
}

function readCache(model) {
  const dirs = [paths.data('instance', 'vectors'), paths.content('instance', 'vectors')];
  for (const dir of dirs) {
    const files = cacheFiles(model, dir);
    if (!fs.existsSync(files.meta) || !fs.existsSync(files.data)) continue;
    const meta = JSON.parse(fs.readFileSync(files.meta, 'utf8'));
    const buf = fs.readFileSync(files.data);
    const copy = Buffer.from(buf);
    return {
      ...meta,
      floats: new Float32Array(copy.buffer, copy.byteOffset, Math.floor(copy.byteLength / 4)),
    };
  }
  return null;
}

function writeCache(model, ids, dim, matrix) {
  const files = cacheFiles(model, paths.data('instance', 'vectors'));
  fs.mkdirSync(files.dir, { recursive: true });
  const buf = Buffer.from(matrix.buffer, matrix.byteOffset, matrix.byteLength);
  fs.writeFileSync(files.data, buf);
  fs.writeFileSync(files.meta, JSON.stringify({ model, dim, ids }));
}

function schedule(docs, model) {
  if (jobs.has(model)) return jobs.get(model);
  const job = buildRemote(docs, model).catch(() => {}).finally(() => jobs.delete(model));
  jobs.set(model, job);
  return job;
}

async function buildRemote(docs, model) {
  const existing = readCache(model);
  const have = new Set(existing?.ids || []);
  const pending = docs.filter((doc) => !have.has(String(doc.id)));
  if (!pending.length) return;
  let width = existing?.dim || 0;
  const ids = existing?.ids ? existing.ids.slice() : [];
  const kept = [];
  if (existing) {
    for (let i = 0; i < existing.ids.length; i += 1) {
      kept.push(existing.floats.subarray(i * existing.dim, (i + 1) * existing.dim));
    }
  }
  for (let i = 0; i < pending.length; i += 8) {
    const batch = pending.slice(i, i + 8);
    const vectors = await embed.embedRemote(batch.map((doc) => doc.text), model);
    if (width && vectors[0].length !== width) throw new Error('嵌入维度与已有缓存不一致');
    width = vectors[0].length;
    vectors.forEach((vec, idx) => {
      ids.push(String(batch[idx].id));
      kept.push(Float32Array.from(vec));
    });
    const matrix = new Float32Array(ids.length * width);
    kept.forEach((vec, idx) => matrix.set(vec, idx * width));
    writeCache(model, ids, width, matrix);
  }
}

async function searchRemote(docs, query, model, topK) {
  const cache = readCache(model);
  if (!cache || cache.ids.length < docs.length) {
    schedule(docs, model);
    return null;
  }
  const vec = await embed.embedQuery(query, model);
  if (vec.length !== cache.dim) return null;
  const hits = rank(vec, cache.ids, cache.floats, cache.dim, cache.dim, 0, topK);
  return toDocs(hits, docs);
}

async function searchAdHoc(docs, query, model, topK) {
  if (!docs.length || docs.length > 24) return null;
  const texts = [query, ...docs.map((doc) => doc.text)];
  let vectors;
  if (embed.isLocal(model)) {
    if (!require('./weights').ready()) return null;
    vectors = [];
    for (const text of texts) vectors.push(await embed.embedLocal(text));
  } else {
    vectors = await embed.embedRemote(texts, model);
  }
  const dim = vectors[0].length;
  const matrix = new Float32Array(docs.length * dim);
  const ids = docs.map((doc, idx) => {
    matrix.set(vectors[idx + 1], idx * dim);
    return String(doc.id);
  });
  return toDocs(rank(vectors[0], ids, matrix, dim, dim, 0, topK), docs);
}

function selfCheck() {
  const native = readCache(NATIVE_MODEL);
  if (!native || !native.ids.length) return { id: '', top: '', score: 0 };
  const query = native.floats.slice(0, native.dim);
  const hits = rank(query, native.ids, native.floats, native.dim, native.dim, 0, 1);
  return { id: String(native.ids[0]), top: hits[0]?.id || '', score: hits[0]?.score || 0 };
}

module.exports = { init, ensureNative, searchLocal, searchRemote, searchAdHoc, selfCheck, schedule };
