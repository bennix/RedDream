const fs = require('fs');
const path = require('path');
const weights = require('../native/weights');
const vectors = require('../native/vectors');

const root = path.join(__dirname, '..');

(async () => {
  weights.init(root);
  if (!weights.ready()) throw new Error('本地 ONNX 权重不完整');
  vectors.init(root);
  const docs = JSON.parse(fs.readFileSync(path.join(root, 'instance', 'knowledge-docs.json'), 'utf8'));
  await vectors.ensureNative(docs);
  const geometry = vectors.selfCheck();
  if (geometry.top !== geometry.id || geometry.score < 0.99) {
    throw new Error(`本地向量自检失败 ${JSON.stringify(geometry)}`);
  }
  const sample = docs.find((doc) => String(doc.text).includes('林黛玉') && String(doc.text).length < 240) || docs[0];
  const own = await vectors.searchLocal(docs, sample.text, 3);
  const asked = await vectors.searchLocal(docs, '林黛玉进贾府', 5);
  const brief = asked.map((hit) => ({
    id: hit.id,
    score: Number(hit.distance.toFixed(3)),
    text: String(hit.text).replace(/\s+/g, ' ').slice(0, 42),
  }));
  console.log(JSON.stringify({
    runtime: process.versions.electron ? `electron ${process.versions.electron}` : `node ${process.version}`,
    geometry,
    own: { id: sample.id, top: own[0] && own[0].id, score: own[0] && Number(own[0].distance.toFixed(3)) },
    hits: brief,
  }));
  if (!own.length || own[0].id !== sample.id || own[0].distance < 0.98) {
    throw new Error('同一段文字没有检索回自己');
  }
  if (!asked.length || asked[0].distance < 0.35) throw new Error('问句没有落到相关文档');
})().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
