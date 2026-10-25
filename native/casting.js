const db = require('./db');
const data = require('./data');
const ai = require('./ai');
const sessions = require('./sessions');

const MAX_FILES = 5;
const MAX_FILE_SIZE = 8 * 1024 * 1024;
const MAX_TEXT_CHARS = 6000;
const IMAGE_EXTS = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' };
const TEXT_EXTS = new Set(['.txt', '.md']);

function extOf(name) {
  const idx = String(name || '').lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

async function pdfText(raw, filename) {
  let pdf;
  try { pdf = require('pdf-parse/lib/pdf-parse.js'); } catch (_) { pdf = require('pdf-parse'); }
  try {
    const parsed = await pdf(raw);
    const text = String(parsed.text || '').trim();
    if (!text) throw new Error(`PDF「${filename}」没有可提取的文字（可能是扫描件），请改用图片或文本上传`);
    return text;
  } catch (err) {
    if (err instanceof Error && err.message.includes('没有可提取')) throw err;
    throw new Error(`PDF「${filename}」解析失败：${err.message || err}`);
  }
}

async function parseAttachments(files) {
  if (files.length > MAX_FILES) throw new Error(`最多上传 ${MAX_FILES} 个附件`);
  const parts = [];
  const summaries = [];
  for (const file of files) {
    const filename = file.filename || '未命名';
    const ext = extOf(filename);
    const raw = file.buffer;
    if (!raw?.length) throw new Error(`附件「${filename}」为空文件`);
    if (raw.length > MAX_FILE_SIZE) throw new Error(`附件「${filename}」超过 8MB 大小限制`);
    const mime = IMAGE_EXTS[ext] || (String(file.mime || '').startsWith('image/') ? file.mime : '');
    if (mime && IMAGE_EXTS[ext] || (mime && ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(mime))) {
      parts.push({ type: 'image_url', image_url: { url: `data:${mime};base64,${raw.toString('base64')}` } });
      summaries.push(`${filename}（照片）`);
    } else if (TEXT_EXTS.has(ext)) {
      parts.push({ type: 'text', text: `【文本材料：${filename}】\n${raw.toString('utf8').slice(0, MAX_TEXT_CHARS)}` });
      summaries.push(`${filename}（文本材料）`);
    } else if (ext === '.pdf') {
      const text = (await pdfText(raw, filename)).slice(0, MAX_TEXT_CHARS);
      parts.push({ type: 'text', text: `【PDF 材料：${filename}】\n${text}` });
      summaries.push(`${filename}（PDF 材料）`);
    } else {
      throw new Error(`附件「${filename}」格式不支持。支持：图片（jpg/png/webp/gif）、文本（txt/md）、PDF`);
    }
  }
  return { parts, summaries };
}

function roleCatalog() {
  return Object.entries(data.load('characters.json'))
    .sort((a, b) => Number(b[1].importance || 0) - Number(a[1].importance || 0))
    .slice(0, 30)
    .map(([name, info]) => `- ${name}（${info.family || ''}/${info.role || ''}，${info.gender || ''}）：${info.personality || ''}；命运：${info.fate || ''}`)
    .join('\n');
}

function systemPrompt() {
  return `你是一位专精于《红楼梦》的文学研究者，同时具备影视选角指导经验。现在有候选演员的材料（可能包括照片、简历、演员本人对《红楼梦》及角色的理解，材料不一定齐全），请你从研究者角度完成选角评估：
1. 逐份点评材料：外形气质（如有照片）、专业经历（如有简历）、对原著与角色的理解深度（如有个人看法）；
2. 给出该候选人最适合出演的 1-3 个《红楼梦》人物，按适配度排序，并结合人物的性格、身份、命运与原著章回依据说明理由；
3. 指出不适配的因素或需要弥补的差距；
4. 最后给出总体结论：是否建议录用、建议试戏的角色与场次（对应章回情节）。
评估须依据小说原著事实，不得编造原著之外的情节。材料缺失的维度请明确说明「该维度暂无材料，无法评估」，不要臆测。

【可供匹配的主要人物】
${roleCatalog()}`;
}

function summaryText(name, notes, summaries) {
  const lines = ['【选角评估】'];
  if (name) lines.push(`候选人：${name}`);
  lines.push(`提交材料：${summaries.length ? summaries.join('、') : '无附件'}`);
  if (notes) lines.push(`补充说明：${notes}`);
  return lines.join('\n');
}

async function evaluate(form) {
  const files = form.files || [];
  const candidateName = String(form.candidate_name || '').trim();
  const notes = String(form.notes || '').trim();
  if (!files.length && !notes) return { error: '请至少上传一份材料或填写说明', status: 400 };
  let parts;
  let summaries;
  try {
    ({ parts, summaries } = await parseAttachments(files));
  } catch (err) {
    return { error: err.message || String(err), status: 400 };
  }
  const sessionId = Number(form.session_id);
  const session = Number.isInteger(sessionId) ? db.get('SELECT * FROM sessions WHERE id = ?', [sessionId]) : null;
  const saved = summaryText(candidateName, notes, summaries);
  if (session) {
    sessions.addMessage(session.id, 'user', saved);
    if (sessions.messageCount(session.id) === 1 && session.title === '新会话') {
      db.transaction(() => {
        db.run('UPDATE sessions SET title = ? WHERE id = ?', [candidateName ? `选角评估：${candidateName}` : '选角评估', session.id]);
      });
    }
  }
  const messages = [
    { role: 'system', content: systemPrompt() },
    { role: 'user', content: [{ type: 'text', text: `请评估以下候选演员的材料。${candidateName ? `候选人姓名：${candidateName}。` : ''}${notes ? `\n研究者补充说明：${notes}` : ''}` }, ...parts] },
  ];
  return (async function* generate() {
    try {
      let full = '';
      for await (const chunk of ai.stream(messages)) {
        full += chunk;
        yield { content: chunk };
      }
      if (session) sessions.addMessage(session.id, 'assistant', full);
      yield { done: true };
    } catch (err) {
      const message = err?.message || String(err);
      yield { error: message.includes('API Key') ? message : `评估失败: ${message}` };
    }
  })();
}

module.exports = { evaluate };
