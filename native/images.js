const http = require('./http');
const db = require('./db');
const data = require('./data');
const settings = require('./settings');

const VERTEX = 'https://zenmux.ai/api/vertex-ai';
const STYLE_PROMPTS = {
  gongbi: '工笔重彩风格，线条精细，设色雅致，衣纹、发饰、园林器物刻画严谨，具有明清仕女画与古典人物画的细腻质感',
  realistic: '写实风格，真实光影，电影级构图，人物面部与服饰具有可信细节，但保持古典小说人物的历史感，不使用现代服装',
  guofeng: '国风审美，古典园林、绢本色调、东方构图，兼具传统绘画意境与现代视觉完成度',
};

function characterInfo(name) {
  const info = data.load('characters.json')[name];
  if (!info) throw new Error('人物不存在');
  const protagonist = data.load('protagonists.json').find((item) => item.name === name) || {};
  return { name, ...info, ...protagonist };
}

function characterEvents(name) {
  return data.load('events.json').filter((event) => (event.characters || []).includes(name)).slice(0, 4);
}

function sessionContext(sessionId) {
  if (!sessionId) return '当前没有可用会话内容，只依据人物资料和小说事件生成。';
  const messages = db.all('SELECT role, content FROM messages WHERE session_id = ? ORDER BY id DESC LIMIT 8', [sessionId]).reverse();
  if (!messages.length) return '当前会话暂无内容，只依据人物资料和小说事件生成。';
  return messages.map((m) => `${m.role === 'user' ? '用户' : 'AI'}：${String(m.content || '').trim().replace(/\n/g, ' ').slice(0, 420)}`).join('\n');
}

function buildPrompt(character, sessionId, style, includeSession = true) {
  const info = characterInfo(character);
  const chosen = style || settings.getPlain('image_style', 'gongbi');
  const events = characterEvents(character);
  const eventText = events.map((event) => `- 第${event.chapter}回《${event.name}》：${event.description}`).join('\n') || '- 暂无直接事件，仅依据人物设定。';
  const context = includeSession ? sessionContext(sessionId) : '本次任务是生成人物画像，不依据聊天窗口内容。';
  const task = includeSession
    ? '画面要求：根据当前会话语境选择人物半身像或带环境的叙事场景；'
    : '画面要求：生成清晰的人物画像或半身肖像；神态、服饰、发饰、姿态和气质必须紧扣人物身份、性格与命运；';
  return `请生成《红楼梦》人物“${character}”的单幅图像。\n人物身份：${info.family || ''}/${info.role || ''}。\n性格与命运依据：${info.personality || ''}；${info.fate || ''}。\n可参考事件：\n${eventText}\n当前会话语境：\n${context}\n视觉风格：${STYLE_PROMPTS[chosen] || STYLE_PROMPTS.gongbi}。\n${task}人物服饰、神态、空间和光线必须符合清代贵族府第与《红楼梦》语境；不要出现现代物品、现代文字、水印、字幕、Logo、畸形手指或多余肢体；画面应完整、清晰、适合在文学分析系统中作为单独展示图。`;
}

function buildConversationPrompt(sessionId, style, protagonist) {
  const messages = db.all('SELECT role, content FROM messages WHERE session_id = ? ORDER BY id DESC LIMIT 12', [sessionId]).reverse();
  if (!messages.length) throw new Error('当前会话暂无内容，先完成一轮对话后再生成图像');
  const aiLines = [];
  const userLines = [];
  for (const message of messages) {
    const content = String(message.content || '').trim().replace(/\n/g, ' ');
    if (!content) continue;
    if (message.role === 'assistant') aiLines.push(`- ${content.slice(0, 760)}`);
    else if (message.role === 'user') userLines.push(`- ${content.slice(0, 300)}`);
  }
  if (!aiLines.length) throw new Error('当前会话还没有 AI 回复，先让 AI 回复后再生成图像');
  const chosen = style || settings.getPlain('image_style', 'gongbi');
  return `请根据当前聊天窗口中最近的 AI 回复，生成一幅《红楼梦》叙事场景图。\n${protagonist ? `当前 AI 主人公/视角：${protagonist}。` : '当前 AI 视角：研究者视角。'}\n绘图主体必须来自“AI 回复”里的场景、人物、动作、情绪、空间与事件判断；用户提问只用于理解主题，不能把提问、聊天、问答现场画成画面主体。\nAI 回复重点：\n${aiLines.slice(-4).join('\n')}\n用户问题背景（仅作语义背景，不作为画面主体）：\n${userLines.slice(-3).join('\n') || '- 无'}\n视觉风格：${STYLE_PROMPTS[chosen] || STYLE_PROMPTS.gongbi}。\n画面要求：优先选择 AI 回复中最具体、最有画面感的一幕，形成单幅场景图；人物、动作、空间、光线和器物必须服务于 AI 回复所描述的情境；如对话涉及某位人物，应让人物身份与处境符合《红楼梦》原著；不要生成提问者、回答者、聊天界面、讨论会、现代文字、水印、字幕、Logo、现代物品、畸形手指或多余肢体；画面应完整、清晰、便于在当前对话旁单独查看。`;
}

function dataUrl(raw, mime = 'image/png') {
  return `data:${mime};base64,${raw}`;
}

async function postJson(url, body, key) {
  const resp = await http.request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(body),
  });
  const text = await resp.text();
  let json = {};
  try { json = text ? JSON.parse(text) : {}; } catch (_) { json = { raw: text }; }
  if (!resp.ok) throw new Error(json.error?.message || String(json.raw || text).slice(0, 300) || `绘图失败 ${resp.status}`);
  return json;
}

function fromContent(json) {
  const texts = [];
  for (const candidate of json.candidates || []) {
    for (const part of candidate.content?.parts || []) {
      if (part.text) texts.push(part.text);
      const inline = part.inlineData || part.inline_data;
      if (inline?.data) return dataUrl(inline.data, inline.mimeType || inline.mime_type || 'image/png');
    }
  }
  throw new Error(`绘图接口没有返回图片数据${texts.length ? `：${texts.join('；').slice(0, 240)}` : ''}`);
}

function fromPredict(json) {
  const pred = (json.predictions || [])[0];
  const raw = pred?.bytesBase64Encoded || pred?.bytes_base64_encoded;
  if (!raw) throw new Error('绘图接口没有返回图片数据');
  return dataUrl(raw, pred.mimeType || pred.mime_type || 'image/png');
}

async function generateDataUrl(model, prompt, keyOverride) {
  const using = keyOverride || settings.getEncrypted('api_key');
  if (!using) throw new Error('API Key 未设置，请先在设置中配置 ZenMux API Key。还没有 Key 可用邀请码 https://zenmux.ai/invite/GBQMC5');
  const encoded = model.startsWith('models/') ? model : `models/${model}`;
  if (model.startsWith('google/')) {
    const json = await postJson(`${VERTEX}/v1beta/${encoded}:generateContent`, {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
    }, using);
    return fromContent(json);
  }
  const json = await postJson(`${VERTEX}/v1beta/${encoded}:predict`, {
    instances: [{ prompt }],
    parameters: { sampleCount: 1 },
  }, using);
  return fromPredict(json);
}

async function generate({ character, sessionId = null, style, model, apiKey, includeSessionContext = true }) {
  const chosenStyle = style || settings.getPlain('image_style', 'gongbi');
  const chosenModel = model || settings.getPlain('active_image_model', 'openai/gpt-image-2');
  const prompt = buildPrompt(character, sessionId, chosenStyle, includeSessionContext);
  return {
    image: await generateDataUrl(chosenModel, prompt, apiKey),
    prompt,
    model: chosenModel,
    style: chosenStyle,
    type: 'character_portrait',
  };
}

async function generateConversation({ sessionId, style, model, apiKey, protagonist }) {
  const chosenStyle = style || settings.getPlain('image_style', 'gongbi');
  const chosenModel = model || settings.getPlain('active_image_model', 'openai/gpt-image-2');
  const prompt = buildConversationPrompt(sessionId, chosenStyle, protagonist);
  return {
    image: await generateDataUrl(chosenModel, prompt, apiKey),
    prompt,
    model: chosenModel,
    style: chosenStyle,
    type: 'conversation_scene',
  };
}

async function generateFromPrompt({ prompt, style, model, apiKey, imageType = 'custom' }) {
  const text = String(prompt || '').trim();
  if (!text) throw new Error('绘图提示词不能为空');
  const chosenStyle = style || settings.getPlain('image_style', 'gongbi');
  const chosenModel = model || settings.getPlain('active_image_model', 'openai/gpt-image-2');
  return {
    image: await generateDataUrl(chosenModel, text, apiKey),
    prompt: text,
    model: chosenModel,
    style: chosenStyle,
    type: imageType,
  };
}

function conversationPayload({ sessionId, style, model, protagonist }) {
  const chosenStyle = style || settings.getPlain('image_style', 'gongbi');
  const chosenModel = model || settings.getPlain('active_image_model', 'openai/gpt-image-2');
  return {
    prompt: buildConversationPrompt(sessionId, chosenStyle, protagonist),
    model: chosenModel,
    style: chosenStyle,
    type: 'conversation_scene',
  };
}

module.exports = {
  STYLE_PROMPTS, generate, generateConversation, generateFromPrompt, conversationPayload,
};
