const db = require('./db');
const ai = require('./ai');
const rag = require('./rag');

const SUMMARY_THRESHOLD = 20;
const SUMMARY_SYSTEM_PROMPT = `你是红楼梦研究专家。对以下对话提取 3-5 条核心知识点（Key Points）。
要求：
- 每条不超过 50 字
- 只保留有分析价值的结论，丢弃寒暄和简单问答
- 提取涉及的人物名和事件名作为标签

输出严格 JSON 格式（不要加 markdown 代码块）：
{"key_points": ["...", "..."], "topics": ["人物1", "事件1"]}`;

function shouldSummarize(sessionId) {
  const count = db.get('SELECT COUNT(*) AS n FROM messages WHERE session_id = ?', [sessionId]).n;
  const existing = db.get('SELECT COUNT(*) AS n FROM session_summaries WHERE session_id = ?', [sessionId]).n;
  return count >= SUMMARY_THRESHOLD && existing === 0;
}

async function generateSummary(sessionId) {
  const messages = db.all('SELECT role, content FROM messages WHERE session_id = ? ORDER BY created_at, id', [sessionId]);
  const conv = messages.map((m) => `${m.role}: ${String(m.content).slice(0, 300)}`).join('\n');
  let keyPoints = [];
  let topics = [];
  try {
    const result = await ai.complete([
      { role: 'system', content: SUMMARY_SYSTEM_PROMPT },
      { role: 'user', content: `对话内容：\n${conv.slice(0, 3000)}` },
    ]);
    const clean = result.trim().replace(/^```[a-zA-Z]*\s*|\s*```$/g, '');
    const data = JSON.parse(clean);
    keyPoints = data.key_points || [];
    topics = data.topics || [];
  } catch (_) {
    keyPoints = messages.filter((m) => m.role === 'assistant').slice(0, 3).map((m) => String(m.content).slice(0, 100));
  }
  const summaryText = keyPoints.join(' | ');
  const now = new Date().toISOString();
  const id = db.transaction(() => {
    db.run(
      'INSERT INTO session_summaries (session_id, summary, topics, created_at) VALUES (?, ?, ?, ?)',
      [sessionId, summaryText, JSON.stringify(topics), now],
    );
  });
  rag.addSummary(String(id), summaryText, topics);
  return { id, summary: summaryText, topics };
}

module.exports = { shouldSummarize, generateSummary };
