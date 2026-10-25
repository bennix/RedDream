const fs = require('fs');
const path = require('path');
const paths = require('./paths');

const SCHEMA = [
  `CREATE TABLE sessions (
    id INTEGER NOT NULL,
    title VARCHAR(200),
    created_at DATETIME,
    updated_at DATETIME,
    is_archived BOOLEAN,
    PRIMARY KEY (id)
  )`,
  `CREATE TABLE settings (
    id INTEGER NOT NULL,
    "key" VARCHAR(100) NOT NULL,
    value TEXT NOT NULL,
    updated_at DATETIME,
    PRIMARY KEY (id),
    UNIQUE ("key")
  )`,
  `CREATE TABLE messages (
    id INTEGER NOT NULL,
    session_id INTEGER NOT NULL,
    role VARCHAR(20) NOT NULL,
    content TEXT NOT NULL,
    created_at DATETIME,
    tokens_used INTEGER,
    PRIMARY KEY (id),
    FOREIGN KEY(session_id) REFERENCES sessions (id)
  )`,
  `CREATE TABLE session_summaries (
    id INTEGER NOT NULL,
    session_id INTEGER NOT NULL,
    summary TEXT NOT NULL,
    topics TEXT,
    created_at DATETIME,
    PRIMARY KEY (id),
    FOREIGN KEY(session_id) REFERENCES sessions (id)
  )`,
];

let db;
let dbPath;

function all(sql, params = []) {
  const stmt = db.prepare(sql);
  if (params.length) stmt.bind(params);
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

function get(sql, params = []) {
  return all(sql, params)[0] || null;
}

function persist() {
  const bytes = db.export();
  fs.writeFileSync(dbPath, Buffer.from(bytes));
  db.run('PRAGMA foreign_keys = ON');
}

function run(sql, params = []) {
  if (params.length) db.run(sql, params);
  else db.run(sql);
}

function transaction(fn) {
  run('BEGIN');
  try {
    fn();
    run('COMMIT');
  } catch (err) {
    try { run('ROLLBACK'); } catch (_) {}
    throw err;
  }
  const inserted = lastId();
  persist();
  return inserted;
}

function lastId() {
  return get('SELECT last_insert_rowid() AS id').id;
}

async function init() {
  const initSqlJs = require('sql.js');
  const wasmDir = path.dirname(require.resolve('sql.js'));
  const SQL = await initSqlJs({
    locateFile: (file) => path.join(wasmDir, file),
  });
  dbPath = paths.data('instance', 'hlm.db');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  if (fs.existsSync(dbPath)) db = new SQL.Database(fs.readFileSync(dbPath));
  else {
    db = new SQL.Database();
    for (const sql of SCHEMA) db.run(sql);
    persist();
  }
  db.run('PRAGMA foreign_keys = ON');
  return { SQL, all, get, run, transaction, lastId, persist };
}

module.exports = { init, all, get, run, transaction, lastId, persist };
