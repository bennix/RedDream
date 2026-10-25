const db = require('./db');
const rag = require('./rag');

function now() {
  return new Date().toISOString();
}

function messageCount(sessionId) {
  return db.get('SELECT COUNT(*) AS n FROM messages WHERE session_id = ?', [sessionId]).n;
}

function toDict(row) {
  return {
    id: row.id,
    title: row.title,
    created_at: row.created_at,
    updated_at: row.updated_at,
    message_count: messageCount(row.id),
  };
}

function list(q) {
  const rows = q
    ? db.all('SELECT * FROM sessions WHERE title LIKE ? ORDER BY updated_at DESC', [`%${q}%`])
    : db.all('SELECT * FROM sessions ORDER BY updated_at DESC');
  return rows.map(toDict);
}

function create(title) {
  const stamp = now();
  const id = db.transaction(() => {
    db.run(
      'INSERT INTO sessions (title, created_at, updated_at, is_archived) VALUES (?, ?, ?, 0)',
      [title || '新会话', stamp, stamp],
    );
  });
  return toDict(db.get('SELECT * FROM sessions WHERE id = ?', [id]));
}

function getSession(id) {
  const row = db.get('SELECT * FROM sessions WHERE id = ?', [id]);
  if (!row) return null;
  const messages = db.all('SELECT id, role, content, created_at FROM messages WHERE session_id = ? ORDER BY id', [id]);
  return { ...toDict(row), messages };
}

function update(id, data) {
  const row = db.get('SELECT * FROM sessions WHERE id = ?', [id]);
  if (!row) return null;
  if (data.title != null) {
    db.transaction(() => {
      db.run('UPDATE sessions SET title = ?, updated_at = ? WHERE id = ?', [data.title, now(), id]);
    });
  }
  return toDict(db.get('SELECT * FROM sessions WHERE id = ?', [id]));
}

function batchDelete(ids) {
  const clean = [...new Set((ids || []).map((id) => Number(id)).filter((id) => Number.isInteger(id)))];
  if (!clean.length) return { error: '未提供 ID', status: 400 };
  const marks = clean.map(() => '?').join(',');
  const summaries = db.all(`SELECT id FROM session_summaries WHERE session_id IN (${marks})`, clean);
  rag.deleteSummaries(summaries.map((row) => String(row.id)));
  db.transaction(() => {
    db.run(`DELETE FROM messages WHERE session_id IN (${marks})`, clean);
    db.run(`DELETE FROM session_summaries WHERE session_id IN (${marks})`, clean);
    db.run(`DELETE FROM sessions WHERE id IN (${marks})`, clean);
  });
  return { deleted: clean.length };
}

function fmtMinute(value) {
  const match = String(value || '').match(/(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
  return match ? `${match[1]} ${match[2]}` : String(value || '');
}

function exportSessions(ids, format) {
  const clean = (ids || []).map((id) => Number(id)).filter((id) => Number.isInteger(id));
  if (!clean.length) return { sessions: [] };
  const marks = clean.map(() => '?').join(',');
  const sessions = db.all(`SELECT * FROM sessions WHERE id IN (${marks})`, clean);
  if (format === 'markdown') {
    const lines = [];
    for (const session of sessions) {
      lines.push(`# ${session.title}\n\n**时间：** ${fmtMinute(session.created_at)}\n`);
      const messages = db.all('SELECT role, content FROM messages WHERE session_id = ? ORDER BY id', [session.id]);
      for (const message of messages) {
        const prefix = message.role === 'user' ? '**用户：**' : '**AI：**';
        lines.push(`${prefix} ${message.content}\n`);
      }
      lines.push('\n---\n');
    }
    return { format: 'markdown', body: lines.join('\n') };
  }
  const result = sessions.map((session) => ({
    id: session.id,
    title: session.title,
    created_at: session.created_at,
    messages: db.all('SELECT id, role, content, created_at FROM messages WHERE session_id = ? ORDER BY id', [session.id]),
  }));
  return { format: 'json', body: JSON.stringify(result, null, 2) };
}

function addMessage(sessionId, role, content) {
  const stamp = now();
  return db.transaction(() => {
    db.run(
      'INSERT INTO messages (session_id, role, content, created_at, tokens_used) VALUES (?, ?, ?, ?, 0)',
      [sessionId, role, content, stamp],
    );
    db.run('UPDATE sessions SET updated_at = ? WHERE id = ?', [stamp, sessionId]);
  });
}

module.exports = { list, create, getSession, update, batchDelete, exportSessions, addMessage, messageCount };
