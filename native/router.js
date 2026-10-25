const fs = require('fs');
const path = require('path');
const paths = require('./paths');
const ai = require('./ai');
const proxy = require('./proxy');
const sessions = require('./sessions');
const chat = require('./chat');
const graph = require('./graph');
const settings = require('./settings');
const council = require('./council');
const images = require('./images');
const videos = require('./videos');
const casting = require('./casting');
const pages = require('./pages');
const weights = require('./weights');

let staticDir;

function init() {
  staticDir = paths.content('app', 'static');
}

function json(data, status = 200) {
  return {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(data),
  };
}

function html(body, status = 200) {
  return { status, headers: { 'Content-Type': 'text/html; charset=utf-8' }, body };
}

function sse(iterable) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        for await (const item of iterable) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(item)}\n\n`));
        }
      } catch (err) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: err.message || String(err) })}\n\n`));
      } finally {
        controller.close();
      }
    },
  });
  return {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' },
    body: stream,
  };
}

function clientError(err) {
  const msg = err?.message || String(err);
  return err?.status === 400 || /未设置|请选择|不存在|不能为空|暂无|还没有|仅支持|无法解析|缺少|格式不支持|超过 8MB|没有可提取/.test(msg);
}

function mime(file) {
  const ext = path.extname(file).toLowerCase();
  return {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.mp4': 'video/mp4',
    '.txt': 'text/plain; charset=utf-8',
    '.md': 'text/markdown; charset=utf-8',
  }[ext] || 'application/octet-stream';
}

function staticFile(pathname, headers) {
  const rel = pathname.replace(/^\/static\//, '');
  const generatedRoot = path.resolve(paths.data('generated'));
  if (rel.startsWith('generated/')) {
    const generated = path.resolve(generatedRoot, rel.slice('generated/'.length));
    if (generated.startsWith(`${generatedRoot}${path.sep}`) && fs.existsSync(generated) && fs.statSync(generated).isFile()) {
      return sendFile(generated, headers);
    }
  }
  const root = path.resolve(staticDir);
  const file = path.resolve(root, rel);
  if (file !== root && !file.startsWith(`${root}${path.sep}`)) return json({ error: '路径无效' }, 403);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return json({ error: '文件不存在' }, 404);
  return sendFile(file, headers);
}

function sendFile(file, headers) {
  const data = fs.readFileSync(file);
  const type = mime(file);
  const range = headers.range || headers.Range;
  if (range && type === 'video/mp4') {
    const match = /bytes=(\d*)-(\d*)/.exec(range);
    const size = data.length;
    let start = match && match[1] ? Number(match[1]) : 0;
    let end = match && match[2] ? Number(match[2]) : size - 1;
    if (start > end || start >= size) return { status: 416, headers: { 'Content-Range': `bytes */${size}` }, body: '' };
    end = Math.min(end, size - 1);
    const slice = data.subarray(start, end + 1);
    return {
      status: 206,
      headers: {
        'Content-Type': type,
        'Content-Range': `bytes ${start}-${end}/${size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': String(slice.length),
      },
      body: slice,
    };
  }
  return {
    status: 200,
    headers: { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(data.length) },
    body: data,
  };
}

function bodyOf(req) {
  return req.json || {};
}

async function handle(req) {
  const method = String(req.method || 'GET').toUpperCase();
  const pathname = req.pathname || '/';
  const query = req.searchParams || new URLSearchParams();
  const headers = req.headers || {};

  if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) return html(pages.indexPage());
  const sourceMatch = pathname.match(/^\/source\/novel\/(\d+)$/);
  if (method === 'GET' && sourceMatch) {
    const page = pages.sourcePage(Number(sourceMatch[1]), query.get('embed') === '1');
    return page ? html(page) : html('<h1>原文不存在</h1>', 404);
  }
  if (pathname.startsWith('/static/')) return staticFile(pathname, headers);

  try {
    if (pathname === '/api/sessions' && method === 'GET') return json(sessions.list(query.get('q') || ''));
    if (pathname === '/api/sessions' && method === 'POST') return json(sessions.create(bodyOf(req).title), 201);
    if (pathname === '/api/sessions/batch-delete' && method === 'POST') {
      const result = sessions.batchDelete(bodyOf(req).ids);
      return result.error ? json(result, result.status || 400) : json(result);
    }
    if (pathname === '/api/sessions/export' && method === 'POST') {
      const data = bodyOf(req);
      const exported = sessions.exportSessions(data.ids, data.format);
      if (exported.format === 'markdown') {
        return {
          status: 200,
          headers: { 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Disposition': 'attachment; filename=hlm_sessions.md' },
          body: exported.body,
        };
      }
      return {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename=hlm_sessions.json' },
        body: exported.body,
      };
    }
    const sessionMatch = pathname.match(/^\/api\/sessions\/(\d+)$/);
    if (sessionMatch && method === 'GET') {
      const session = sessions.getSession(Number(sessionMatch[1]));
      return session ? json(session) : json({ error: '会话不存在' }, 404);
    }
    if (sessionMatch && method === 'PATCH') {
      const session = sessions.update(Number(sessionMatch[1]), bodyOf(req));
      return session ? json(session) : json({ error: '会话不存在' }, 404);
    }
    if (pathname === '/api/chat/stream' && method === 'POST') {
      const result = await chat.streamChat(bodyOf(req));
      if (result?.status) return json({ error: result.error }, result.status);
      return sse(result);
    }
    if (pathname === '/api/network' && method === 'GET') return json(await proxy.ensure());
    if (pathname === '/api/network/detect' && method === 'POST') return json(await proxy.ensure(true));
    if (pathname === '/api/settings' && method === 'GET') return json(settings.getAllConfig());
    if (pathname === '/api/settings' && method === 'POST') return json({ success: true, config: settings.save(bodyOf(req)) });
    if (pathname === '/api/settings/test-key' && method === 'POST') {
      const data = bodyOf(req);
      const result = await ai.testKey(String(data.api_key || '').trim() || null, String(data.model || '').trim() || null);
      return json({ success: true, ...result });
    }
    if (pathname === '/api/settings/test-model' && method === 'POST') {
      const data = bodyOf(req);
      const result = await ai.testModel(String(data.model || '').trim() || null, String(data.api_key || '').trim() || null);
      return json({ success: true, ...result });
    }
    if (pathname === '/api/embeddings/status' && method === 'GET') return json(weights.status());
    if (pathname === '/api/embeddings/download' && method === 'POST') return json(weights.startDownload());
    if (pathname === '/api/graph/data' && method === 'GET') {
      const raw = (query.get('chapter') || '').trim();
      let chapter = null;
      if (raw) {
        const num = Number(raw);
        if (Number.isFinite(num)) chapter = Math.max(1, Math.min(120, num));
      }
      return json(graph.graphData(chapter));
    }
    if (pathname === '/api/graph/timeline' && method === 'GET') return json(graph.timeline());
    if (pathname === '/api/graph/protagonists' && method === 'GET') return json({ protagonists: graph.protagonists() });
    const characterMatch = pathname.match(/^\/api\/graph\/character\/(.+)$/);
    if (characterMatch && method === 'GET') {
      const detail = graph.characterDetail(decodeURIComponent(characterMatch[1]));
      return detail ? json(detail) : json({ error: '人物不存在' }, 404);
    }
    const eventMatch = pathname.match(/^\/api\/graph\/event\/([^/]+)$/);
    if (eventMatch && method === 'GET') {
      const detail = graph.eventDetail(decodeURIComponent(eventMatch[1]));
      return detail ? json(detail) : json({ error: '事件不存在' }, 404);
    }
    if (pathname === '/api/council/templates' && method === 'GET') {
      return json({ templates: council.templates(), participants: council.protagonists() });
    }
    if (pathname === '/api/council/discuss' && method === 'POST') {
      const data = bodyOf(req);
      return json(await council.discuss(data.topic_id, data.custom_topic));
    }
    if (pathname === '/api/council/stream' && method === 'POST') {
      const data = bodyOf(req);
      return sse(council.streamDiscussion(data.topic_id, data.custom_topic, data.rounds ?? 3));
    }
    if (pathname === '/api/images/generate' && method === 'POST') {
      const data = bodyOf(req);
      const character = String(data.character || '').trim();
      if (!character) return json({ error: '请选择人物' }, 400);
      const result = await images.generate({
        character,
        style: String(data.style || '').trim() || null,
        model: String(data.model || '').trim() || null,
        includeSessionContext: false,
      });
      return json(result);
    }
    if (pathname === '/api/images/conversation' && method === 'POST') {
      const data = bodyOf(req);
      const sessionId = Number(data.session_id);
      if (!Number.isInteger(sessionId)) return json({ error: '当前没有可用会话' }, 400);
      const prompt = String(data.prompt || '').trim();
      const result = prompt
        ? await images.generateFromPrompt({
          prompt, style: data.style, model: data.model, imageType: 'conversation_scene',
        })
        : await images.generateConversation({
          sessionId, style: data.style, model: data.model, protagonist: data.protagonist,
        });
      return json(result);
    }
    if (pathname === '/api/images/conversation/prompt' && method === 'POST') {
      const data = bodyOf(req);
      const sessionId = Number(data.session_id);
      if (!Number.isInteger(sessionId)) return json({ error: '当前没有可用会话' }, 400);
      return json(images.conversationPayload({
        sessionId, style: data.style, model: data.model, protagonist: data.protagonist,
      }));
    }
    if (pathname === '/api/images/test' && method === 'POST') {
      const data = bodyOf(req);
      const result = await images.generate({
        character: '林黛玉',
        style: String(data.style || '').trim() || null,
        model: String(data.model || '').trim() || null,
        apiKey: String(data.api_key || '').trim() || null,
        includeSessionContext: false,
      });
      return json({ success: true, model: result.model, style: result.style, image: result.image, prompt: result.prompt });
    }
    if (pathname === '/api/videos/prompt' && method === 'POST') {
      return json({ prompt: await videos.buildPrompt(bodyOf(req)) });
    }
    if (pathname === '/api/videos/generate' && method === 'POST') return json(await videos.submit(bodyOf(req)));
    const videoMatch = pathname.match(/^\/api\/videos\/status\/([^/]+)$/);
    if (videoMatch && method === 'GET') return json(await videos.poll(decodeURIComponent(videoMatch[1])));
    if (pathname === '/api/casting/evaluate' && method === 'POST') {
      const result = await casting.evaluate(req.form || {});
      if (result?.status) return json({ error: result.error }, result.status);
      return sse(result);
    }
  } catch (err) {
    const msg = err?.message || String(err);
    const status = clientError(err) ? 400 : 502;
    if (pathname === '/api/images/test') {
      return json({ success: false, error: status === 400 ? msg : `绘图模型测试失败：${msg}` }, status);
    }
    if (pathname.startsWith('/api/images/')) {
      return json({ error: status === 400 ? msg : `绘图失败：${msg}` }, status);
    }
    if (pathname.startsWith('/api/videos/')) {
      const missing = pathname.includes('/status/') ? 404 : status;
      return json({ error: status === 400 ? msg : `视频${pathname.includes('prompt') ? '提示词优化' : pathname.includes('status') ? '任务查询' : '生成请求'}失败：${msg}` }, pathname.includes('/status/') && /不存在/.test(msg) ? 404 : missing);
    }
    return json({ error: msg }, status);
  }
  return json({ error: '接口不存在' }, 404);
}

module.exports = { init, handle, json };
