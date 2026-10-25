const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const http = require('./http');
const paths = require('./paths');
const ai = require('./ai');
const settings = require('./settings');
const { STYLE_PROMPTS } = require('./images');

const VERTEX = 'https://zenmux.ai/api/vertex-ai';
const DURATIONS = new Set([4, 6, 8]);
const MAX_POLL_FAILURES = 5;
const DEFAULT_PROMPT = '以参考图为起始帧，让画面自然、缓慢地动起来：人物的眼神、衣袂、发饰与环境中的烛光、纱幔、花木产生符合《红楼梦》氛围的细微动态；镜头缓慢推移，保持原画的构图、人物身份与绘画风格；不要出现文字、水印、字幕或现代物品。';
const PROMPT_SYSTEM = `你是图生视频的提示词导演，为图生视频模型（如 Veo）撰写提示词。视频以用户提供的参考图为起始帧，参考图内容由其绘图提示词描述。请根据参考图与上下文写一段优化后的中文视频提示词，要求：
1. 主体动态：让参考图中的人物与环境产生自然、缓慢、符合《红楼梦》氛围的细微动态（如眼神、衣袂、发饰、烛光、纱幔、花木）；
2. 运镜设计：明确一种与时长匹配的缓慢优雅运镜（如缓慢推近、拉远、横移、环绕、摇移），时长越短运镜越单一克制；
3. 美学氛围：光影、色调与氛围须契合画面视觉风格与古典意境；
4. 一致性：保持参考图的构图、人物身份与绘画风格不变；
5. 约束：不出现文字、水印、字幕、Logo、现代物品，人物面部与肢体不畸变。
只输出提示词正文本身，一段话，120～220 字，不要解释、标题、引号或列表。`;

const jobs = new Map();

function init() {}

function decodeImage(imageData) {
  const rawText = String(imageData || '').trim();
  if (!rawText) throw new Error('缺少参考图，请先生成图片');
  let mime = 'image/png';
  let b64 = rawText;
  const match = rawText.match(/^data:(image\/[\w.+-]+);base64,(.+)$/s);
  if (match) {
    mime = match[1];
    b64 = match[2];
  }
  const buf = Buffer.from(b64, 'base64');
  if (!buf.length) throw new Error('参考图数据无法解析');
  return { b64, mime };
}

function modelPath(model) {
  const slash = model.indexOf('/');
  if (slash === -1) return `publishers/google/models/${model}`;
  return `publishers/${model.slice(0, slash)}/models/${model.slice(slash + 1)}`;
}

async function buildPrompt({ imagePrompt = '', character = '', style = '', duration }) {
  let seconds = Number.parseInt(duration || 5, 10);
  if (!Number.isFinite(seconds)) seconds = 5;
  const lines = [`视频时长：${seconds} 秒。`];
  if (character) lines.push(`画面人物/主题：${character}。`);
  if (STYLE_PROMPTS[style]) lines.push(`参考图视觉风格：${STYLE_PROMPTS[style]}。`);
  const promptText = String(imagePrompt || '').trim();
  lines.push(promptText ? `参考图的绘图提示词：\n${promptText}` : '参考图没有绘图提示词，按《红楼梦》古典人物场景理解画面。');
  let prompt = await ai.complete([
    { role: 'system', content: PROMPT_SYSTEM },
    { role: 'user', content: lines.join('\n') },
  ]);
  prompt = String(prompt || '').trim().replace(/^["“”]|["“”]$/g, '');
  if (!prompt) throw new Error('AI 未返回有效的视频提示词');
  return prompt;
}

async function submit({ image, prompt, model, duration }) {
  const decoded = decodeImage(image);
  const chosenModel = String(model || '').trim() || settings.getPlain('active_video_model', 'google/veo-3.1-generate-001');
  const seconds = Number.parseInt(duration || 4, 10);
  if (!DURATIONS.has(seconds)) throw new Error('视频时长仅支持 4、6、8 秒');
  const text = String(prompt || '').trim() || DEFAULT_PROMPT;
  const key = settings.getEncrypted('api_key');
  if (!key) throw new Error('API Key 未设置，请先在设置中配置 ZenMux API Key。还没有 Key 可用邀请码 https://zenmux.ai/invite/GBQMC5');
  const resp = await http.request(`${VERTEX}/v1/${modelPath(chosenModel)}:predictLongRunning`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      instances: [{ prompt: text, image: { bytesBase64Encoded: decoded.b64, mimeType: decoded.mime } }],
      parameters: { durationSeconds: seconds },
    }),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(json.error?.message || `视频生成请求失败 ${resp.status}`);
  const jobId = crypto.randomBytes(16).toString('hex');
  jobs.set(jobId, {
    name: json.name,
    status: 'running',
    video: null,
    error: null,
    model: chosenModel,
    duration: seconds,
    prompt: text,
    pollFailures: 0,
    key,
  });
  return { job_id: jobId, model: chosenModel, duration: seconds, prompt: text };
}

function saveVideo(jobId, raw) {
  const dir = paths.data('generated');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${jobId}.mp4`), raw);
  return `/static/generated/${jobId}.mp4`;
}

function videoFromResponse(jobId, response) {
  const videos = response?.videos || response?.generatedVideos || response?.generated_videos || response?.generatedSamples || [];
  const reasons = response?.raiMediaFilteredReasons || response?.rai_media_filtered_reasons || [];
  if (!videos.length) {
    if (reasons.length) throw new Error(`视频被内容安全策略拦截：${reasons[0]}`);
    throw new Error('视频接口没有返回视频数据');
  }
  const video = videos[0].video || videos[0];
  const b64 = video.bytesBase64Encoded || video.videoBytes || video.bytes_base64_encoded;
  if (b64) return saveVideo(jobId, Buffer.from(b64, 'base64'));
  if (video.uri) return video.uri;
  throw new Error('视频接口返回格式无法识别');
}

async function poll(jobId) {
  const job = jobs.get(jobId);
  if (!job) throw new Error('视频任务不存在或已过期');
  const base = { model: job.model, duration: job.duration, prompt: job.prompt };
  if (job.status === 'done') return { status: 'done', video: job.video, ...base };
  if (job.status === 'error') return { status: 'error', error: job.error, ...base };
  try {
    const name = String(job.name || '');
    const url = name.startsWith('http') ? name : `${VERTEX}/v1/${name.replace(/^\//, '')}`;
    const resp = await http.request(url, { headers: { 'x-goog-api-key': job.key } });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(json.error?.message || `查询失败 ${resp.status}`);
    job.pollFailures = 0;
    if (!json.done) return { status: 'running', ...base };
    if (json.error) throw new Error(`视频生成失败：${json.error.message || JSON.stringify(json.error)}`);
    job.video = videoFromResponse(jobId, json.response || json.result || json);
    job.status = 'done';
    return { status: 'done', video: job.video, ...base };
  } catch (err) {
    if (err instanceof Error && /视频/.test(err.message) && !/查询失败|fetch/i.test(err.message)) {
      job.status = 'error';
      job.error = err.message;
      return { status: 'error', error: job.error, ...base };
    }
    job.pollFailures += 1;
    if (job.pollFailures < MAX_POLL_FAILURES) return { status: 'running', ...base };
    job.status = 'error';
    job.error = `视频任务查询失败：${err.message || err}`;
    return { status: 'error', error: job.error, ...base };
  }
}

module.exports = { init, buildPrompt, submit, poll };
