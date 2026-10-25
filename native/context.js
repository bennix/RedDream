const db = require('./db');
const data = require('./data');
const rag = require('./rag');
const source = require('./source');

const RECENT_MESSAGES_LIMIT = 10;

function findRelevantCharacters(query) {
  const characters = data.load('characters.json');
  const found = [];
  for (const [name, info] of Object.entries(characters)) {
    if (query.includes(name) || (info.aliases || []).some((alias) => query.includes(alias))) {
      found.push({ name, ...info });
    }
  }
  return found.slice(0, 3);
}

function findProtagonist(name) {
  if (!name) return null;
  const characters = data.load('characters.json');
  const protagonists = data.load('protagonists.json');
  const protagonist = protagonists.find((item) => item.name === name);
  const info = characters[name];
  if (!protagonist || !info) return null;
  return { name, ...info, ...protagonist };
}

function protagonistMemories(name, query) {
  const events = data.load('events.json');
  let related = events.filter((event) => (event.characters || []).includes(name)
    && (query.includes(event.name) || (event.characters || []).some((c) => query.includes(c))));
  if (!related.length) related = events.filter((event) => (event.characters || []).includes(name));
  return related.slice(0, 4);
}

function findRelevantEvents(query) {
  const events = data.load('events.json');
  return events.filter((event) => query.includes(event.name) || (event.characters || []).some((c) => query.includes(c))).slice(0, 2);
}

function buildSystemPrompt(query, protagonistName) {
  const chars = findRelevantCharacters(query);
  const events = findRelevantEvents(query);
  const protagonist = findProtagonist(protagonistName);
  let base = `你是一位专精于《红楼梦》的文学研究专家。你擅长：
1. 分析人物性格、动机和心理
2. 解读人物言行背后的深层原因（结合家族利益、性格、处境）
3. 梳理事件因果关系和人物关系变化
4. 结合原文语境进行考证式分析
回答时请标注相关章回，分析人物行为时结合其性格、处境和利益关系。不得编造小说之外的人物经历、记忆或后设设定。
如果引用或转述原文，请使用 Markdown 超链接指向对应原文页，格式如：[第3回《林黛玉抛父进京都》](/source/novel/3)。`;

  if (protagonist) {
    const memories = protagonistMemories(protagonist.name, query);
    const memoryInfo = memories.map((event) => `- 第${event.chapter}回《${event.name}》：${event.description}；影响：${event.consequence}`).join('\n')
      || '- 暂无与本题直接相关的事件，只能依据人物已知性格谨慎作答。';
    base += `\n\n【当前用户选择的 AI 化主人公】\n${protagonist.name}（${protagonist.family || ''}/${protagonist.role || ''}）：${protagonist.personality || ''}；命运：${protagonist.fate || ''}\n口吻约束：${protagonist.voice || ''}\n记忆边界：${protagonist.memory_policy || ''}\n可用记忆：\n${memoryInfo}\n当前对话默认进入该人物身份。请优先以该人物第一人称作答，语气、价值判断和关注点贴合其性格与小说处境；同时只允许使用小说事实与系统提供的可用记忆，不能为该人物虚构现代经历或额外记忆。如必须给研究者解释，请先以角色说法回应，再用简短括注说明章回依据。`;
  }
  if (chars.length) {
    base += `\n\n【相关人物背景】\n${chars.map((c) => `- ${c.name}（${c.family || ''}/${c.role || ''}）：${c.personality || ''}；命运：${c.fate || ''}`).join('\n')}`;
  }
  if (events.length) {
    base += `\n\n【相关事件】\n${events.map((e) => `- 第${e.chapter}回《${e.name}》：${e.description}；起因：${e.cause}；影响：${e.consequence}`).join('\n')}`;
  }
  return base;
}

async function buildRagContext(query) {
  const parts = [];
  const knowledge = await rag.searchKnowledge(query, 5);
  if (knowledge.length) {
    parts.push('【原文与分析知识库】');
    for (const item of knowledge) {
      let prefix;
      if (item.source === 'novel') {
        const url = source.sourceUrl(item.chapter);
        const titleText = item.chapter_title || `第${item.chapter}回`;
        prefix = url ? `原文片段 [${titleText}](${url})：` : `第${item.chapter}回《${item.chapter_title}》原文：`;
      } else prefix = `学术分析《${item.file || '分析'}》：`;
      parts.push(`- ${prefix}${String(item.text).slice(0, 300)}`);
    }
  }
  const summaries = await rag.searchSummaries(query, 3);
  if (summaries.length) {
    parts.push('【历史会话知识】');
    for (const item of summaries) parts.push(`- ${item.text}`);
  }
  return parts.join('\n');
}

function buildHistory(sessionId) {
  const messages = db.all(
    'SELECT role, content FROM messages WHERE session_id = ? ORDER BY created_at DESC, id DESC LIMIT ?',
    [sessionId, RECENT_MESSAGES_LIMIT],
  ).reverse();
  return messages.map((m) => ({ role: m.role, content: m.content }));
}

async function build(sessionId, query, protagonistName) {
  let system = buildSystemPrompt(query, protagonistName);
  const ragCtx = await buildRagContext(query);
  if (ragCtx) system += `\n\n${ragCtx}`;
  return [system, buildHistory(sessionId)];
}

module.exports = { build };
