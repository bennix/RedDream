const fs = require('fs');
const path = require('path');
const paths = require('./paths');
const settings = require('./settings');
const vectors = require('./vectors');
const embed = require('./embed');

let knowledge = [];
let summaries = [];
let summaryFile;

function grams(text) {
  const chars = [...String(text || '').replace(/\s+/g, '')];
  const out = [];
  for (const ch of chars) out.push(ch);
  for (let i = 0; i < chars.length - 1; i += 1) out.push(chars[i] + chars[i + 1]);
  return out;
}

function score(query, text) {
  const q = grams(query);
  if (!q.length || !text) return 0;
  const bag = new Map();
  for (const g of grams(text)) bag.set(g, (bag.get(g) || 0) + 1);
  let hit = 0;
  const seen = new Set();
  for (const g of q) {
    if (seen.has(g) || !bag.has(g)) continue;
    seen.add(g);
    hit += 1;
  }
  let value = hit / Math.sqrt(new Set(q).size);
  if (query && String(text).includes(query)) value += 2;
  return value;
}

function searchDocs(docs, query, topK) {
  return docs
    .map((doc) => ({ doc, score: score(query, doc.text) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map(({ doc, score: distance }) => ({
      id: doc.id,
      text: doc.text,
      source: doc.source || '',
      chapter: doc.chapter || '',
      chapter_title: doc.chapter_title || '',
      file: doc.file || '',
      distance,
    }));
}

function persistSummaries() {
  fs.writeFileSync(summaryFile, JSON.stringify(summaries));
}

async function init(SQL) {
  const bundled = paths.content('instance', 'knowledge-docs.json');
  const local = paths.data('instance', 'knowledge-docs.json');
  summaryFile = paths.data('instance', 'summary-docs.json');
  const cacheFile = fs.existsSync(local) ? local : bundled;
  if (fs.existsSync(cacheFile)) {
    knowledge = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  } else {
    const chromaPath = paths.content('instance', 'chroma', 'chroma.sqlite3');
    const chroma = new SQL.Database(fs.readFileSync(chromaPath));
    const result = chroma.exec(`
      SELECT e.embedding_id,
        MAX(CASE WHEN m.key = 'chroma:document' THEN m.string_value END),
        MAX(CASE WHEN m.key = 'source' THEN m.string_value END),
        MAX(CASE WHEN m.key = 'chapter' THEN m.string_value END),
        MAX(CASE WHEN m.key = 'chapter_title' THEN m.string_value END),
        MAX(CASE WHEN m.key = 'file' THEN m.string_value END)
      FROM embeddings e
      LEFT JOIN embedding_metadata m ON m.id = e.id
      GROUP BY e.id
    `);
    knowledge = (result[0]?.values || []).map((row) => ({
      id: row[0],
      text: row[1] || '',
      source: row[2] || '',
      chapter: row[3] || '',
      chapter_title: row[4] || '',
      file: row[5] || '',
    })).filter((doc) => doc.text);
    chroma.close();
    fs.mkdirSync(path.dirname(local), { recursive: true });
    fs.writeFileSync(local, JSON.stringify(knowledge));
  }
  summaries = fs.existsSync(summaryFile) ? JSON.parse(fs.readFileSync(summaryFile, 'utf8')) : [];
  vectors.init();
}

async function searchKnowledge(query, topK = 5) {
  const lexical = () => {
    try { return searchDocs(knowledge, query, topK); } catch (_) { return []; }
  };
  const model = settings.activeEmbeddingModel();
  try {
    if (embed.isLocal(model)) {
      const hits = await vectors.searchLocal(knowledge, query, topK);
      if (hits.length) return hits;
    } else {
      const hits = await vectors.searchRemote(knowledge, query, model, topK);
      if (hits && hits.length) return hits;
      const localHits = await vectors.searchLocal(knowledge, query, topK);
      if (localHits.length) return localHits;
    }
  } catch (_) {}
  return lexical();
}

async function searchSummaries(query, topK = 3) {
  const model = settings.activeEmbeddingModel();
  try {
    const hits = await vectors.searchAdHoc(summaries, query, model, topK);
    if (hits && hits.length) return hits;
  } catch (_) {}
  try { return searchDocs(summaries, query, topK); } catch (_) { return []; }
}

function addSummary(id, text, topics) {
  const idx = summaries.findIndex((doc) => String(doc.id) === String(id));
  const doc = { id: String(id), text, source: 'summary', topics: (topics || []).join(',') };
  if (idx >= 0) summaries[idx] = doc;
  else summaries.push(doc);
  persistSummaries();
}

function deleteSummaries(ids) {
  const drop = new Set((ids || []).map(String));
  if (!drop.size) return;
  summaries = summaries.filter((doc) => !drop.has(String(doc.id)));
  persistSummaries();
}

module.exports = { init, searchKnowledge, searchSummaries, addSummary, deleteSummaries };
