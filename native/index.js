const path = require('path');
const paths = require('./paths');
const db = require('./db');
const data = require('./data');
const source = require('./source');
const settings = require('./settings');
const graph = require('./graph');
const rag = require('./rag');
const videos = require('./videos');
const pages = require('./pages');
const router = require('./router');

let ready;

async function init(contentRoot, dataRoot) {
  if (ready) return ready;
  paths.init(contentRoot, dataRoot || contentRoot);
  ready = (async () => {
    const database = await db.init();
    data.init();
    source.init();
    settings.init();
    graph.init();
    videos.init();
    pages.init();
    router.init();
    await rag.init(database.SQL);
  })();
  return ready;
}

async function readForm(request) {
  const data = await request.formData();
  const files = [];
  for (const file of data.getAll('files')) {
    if (!file || typeof file.arrayBuffer !== 'function' || !file.name) continue;
    files.push({
      filename: file.name,
      mime: file.type,
      buffer: Buffer.from(await file.arrayBuffer()),
    });
  }
  return {
    candidate_name: data.get('candidate_name') || '',
    notes: data.get('notes') || '',
    session_id: data.get('session_id') || '',
    files,
  };
}

async function fromRequest(request) {
  const url = new URL(request.url);
  const headers = {};
  request.headers.forEach((value, key) => { headers[key.toLowerCase()] = value; });
  const type = headers['content-type'] || '';
  let json;
  let form;
  if (!['GET', 'HEAD'].includes(request.method)) {
    if (type.includes('multipart/form-data')) form = await readForm(request);
    else json = await request.json().catch(() => ({}));
  }
  return router.handle({
    method: request.method,
    pathname: decodeURIComponent(url.pathname),
    searchParams: url.searchParams,
    headers,
    json,
    form,
  });
}

function toResponse(result) {
  const headers = new Headers(result.headers || {});
  if (result.body instanceof ReadableStream) return new Response(result.body, { status: result.status, headers });
  const body = typeof result.body === 'string' || result.body == null
    ? (result.body || '')
    : new Uint8Array(result.body);
  return new Response(body, { status: result.status, headers });
}

module.exports = { init, handle: (...args) => router.handle(...args), fromRequest, toResponse, rootFromHere: () => path.join(__dirname, '..') };
