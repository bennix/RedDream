const db = require('./db');
const ai = require('./ai');
const context = require('./context');
const summary = require('./summary');
const sessions = require('./sessions');

async function streamChat(data) {
  const sessionId = Number(data.session_id);
  const userInput = String(data.message || '').trim();
  const protagonist = String(data.protagonist || '').trim() || null;
  if (!userInput) return { error: '消息不能为空', status: 400 };
  const session = db.get('SELECT * FROM sessions WHERE id = ?', [sessionId]);
  if (!session) return { error: '会话不存在', status: 404 };

  sessions.addMessage(sessionId, 'user', userInput);
  if (sessions.messageCount(sessionId) === 1 && session.title === '新会话') {
    const title = userInput.slice(0, 30) + (userInput.length > 30 ? '…' : '');
    db.transaction(() => db.run('UPDATE sessions SET title = ? WHERE id = ?', [title, sessionId]));
  }

  return (async function* generate() {
    try {
      const [system, history] = await context.build(sessionId, userInput, protagonist);
      const messages = ai.buildMessages(system, history.slice(0, -1), userInput);
      let full = '';
      for await (const chunk of ai.stream(messages)) {
        full += chunk;
        yield { content: chunk };
      }
      sessions.addMessage(sessionId, 'assistant', full);
      yield { done: true, session_id: sessionId };
      try {
        if (summary.shouldSummarize(sessionId)) await summary.generateSummary(sessionId);
      } catch (_) {}
    } catch (err) {
      const message = err?.message || String(err);
      yield { error: message.includes('API Key') ? message : `服务异常: ${message}` };
    }
  })();
}

module.exports = { streamChat };
