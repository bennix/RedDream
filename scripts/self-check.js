const path = require('path');
const fernet = require('../native/fernet');
const native = require('../native');

async function readBody(result) {
  if (typeof result.body === 'string') return result.body;
  if (result.body instanceof Uint8Array || Buffer.isBuffer(result.body)) return result.body.toString('utf8');
  return '';
}

(async () => {
  const root = path.join(__dirname, '..');
  const key = fernet.decodeKey('271647620250636');
  const token = fernet.encrypt('hello-native', key);
  if (fernet.decrypt(token, key) !== 'hello-native') throw new Error('本地密钥往返失败');

  await native.init(root);
  const checks = [];
  async function check(name, req, expect) {
    const result = await native.handle(req);
    const body = await readBody(result);
    if (result.status !== expect) {
      throw new Error(`${name} 状态 ${result.status}，正文 ${body.slice(0, 240)}`);
    }
    checks.push(name);
    return { result, body };
  }

  const page = await check('首页', { method: 'GET', pathname: '/' }, 200);
  if (!page.body.includes('红楼梦') || !page.body.includes('/static/js/chat.js')) throw new Error('首页未包含界面');
  if (!page.body.includes('embeddingModelList') || !page.body.includes('https://zenmux.ai/invite/GBQMC5')) {
    throw new Error('首页缺少嵌入模型或邀请码');
  }
  if (!page.body.includes('testApiKey') || !page.body.includes('testChatModel')) {
    throw new Error('首页缺少 API Key 或模型测试');
  }
  if (!page.body.includes('detectNetwork')) throw new Error('首页缺少代理检测');
  const timeline = await check('时间轴', { method: 'GET', pathname: '/api/graph/timeline' }, 200);
  const timelineJson = JSON.parse(timeline.body);
  if (!timelineJson.chapters?.length) throw new Error('章回时间轴为空');
  const graph = await check('图谱', {
    method: 'GET',
    pathname: '/api/graph/data',
    searchParams: new URLSearchParams('chapter=3'),
  }, 200);
  const graphJson = JSON.parse(graph.body);
  if (!graphJson.nodes?.length) throw new Error('第3回图谱没有人物');
  await check('人物', { method: 'GET', pathname: '/api/graph/character/贾宝玉' }, 200);
  await check('缺失人物', { method: 'GET', pathname: '/api/graph/character/不存在的人物' }, 404);
  const source = await check('原文', { method: 'GET', pathname: '/source/novel/3' }, 200);
  if (!source.body.includes('第 3 回')) throw new Error('原文页未打开第3回');
  await check('样式', { method: 'GET', pathname: '/static/css/style.css' }, 200);
  const settings = await check('设置', { method: 'GET', pathname: '/api/settings' }, 200);
  const settingsJson = JSON.parse(settings.body);
  if (!settingsJson.embedding_models?.includes('local/paraphrase-multilingual-MiniLM-L12-v2')) {
    throw new Error('设置里没有本地嵌入模型');
  }
  if (settingsJson.embedding_status?.state !== 'ready') throw new Error('本地查询权重未就绪');
  const vectors = require('../native/vectors');
  const geometry = vectors.selfCheck();
  if (geometry.top !== geometry.id || geometry.score < 0.99) throw new Error('本地向量库对不上');
  const created = await check('新建会话', {
    method: 'POST',
    pathname: '/api/sessions',
    json: { title: '原生自检' },
  }, 201);
  const session = JSON.parse(created.body);
  await check('删除会话', {
    method: 'POST',
    pathname: '/api/sessions/batch-delete',
    json: { ids: [session.id] },
  }, 200);
  const empty = await check('空消息', {
    method: 'POST',
    pathname: '/api/chat/stream',
    json: { session_id: session.id, message: '   ' },
  }, 400);
  if (!empty.body.includes('消息不能为空')) throw new Error('空消息提示不对');

  console.log(JSON.stringify({
    ok: true,
    chapters: timelineJson.chapters.length,
    nodes: graphJson.nodes.length,
    has_api_key: settingsJson.has_api_key,
    checks,
  }));
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
