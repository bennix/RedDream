// ── 红楼梦对话系统 ─────────────────────────────────────────
let currentSessionId = null;
let isBatchMode = false;
let selectedIds = new Set();
let isStreaming = false;
let protagonistsByName = new Map();
let selectedProtagonist = localStorage.getItem('hlm-selected-protagonist') || '';

const SYSTEM_PERSONA = {
  name: '研究者视角',
  role: '系统',
  asset: '/static/assets/characters/system-scholar.png',
  voice: '以文学研究口吻回答人物、事件与关系问题。'
};

// ── AI 化主人公选择 ─────────────────────────────────────────
async function loadProtagonistSelector() {
  const select = document.getElementById('protagonistSelect');
  if (!select) return;
  const resp = await fetch('/api/graph/protagonists');
  const data = await resp.json();
  const protagonists = data.protagonists || [];
  protagonistsByName = new Map(protagonists.map(p => [p.name, p]));
  select.innerHTML = '<option value="">研究者视角</option>';
  protagonists.forEach(p => {
    const opt = document.createElement('option');
    opt.value = p.name;
    opt.textContent = `${p.name} · ${p.role}`;
    select.appendChild(opt);
  });
  if (selectedProtagonist && protagonistsByName.has(selectedProtagonist)) {
    select.value = selectedProtagonist;
  } else {
    selectedProtagonist = '';
    localStorage.removeItem('hlm-selected-protagonist');
  }
  updateProtagonistUI();
  refreshAssistantAvatars();
}

function selectProtagonist(name) {
  selectedProtagonist = name || '';
  if (selectedProtagonist) {
    localStorage.setItem('hlm-selected-protagonist', selectedProtagonist);
  } else {
    localStorage.removeItem('hlm-selected-protagonist');
  }
  const select = document.getElementById('protagonistSelect');
  if (select && select.value !== selectedProtagonist) select.value = selectedProtagonist;
  updateProtagonistUI();
  refreshAssistantAvatars();
}

function selectedProtagonistInfo() {
  return selectedProtagonist ? protagonistsByName.get(selectedProtagonist) : null;
}

function currentPersonaInfo() {
  return selectedProtagonistInfo() || SYSTEM_PERSONA;
}

function updateProtagonistUI() {
  const persona = currentPersonaInfo();
  const avatar = document.getElementById('identityAvatar');
  const name = document.getElementById('identityName');
  const desc = document.getElementById('identityDesc');
  const input = document.getElementById('chatInput');
  if (avatar) avatar.style.backgroundImage = `url('${persona.asset}')`;
  if (name) name.textContent = selectedProtagonist ? `${persona.name} · 对话中` : persona.name;
  if (desc) desc.textContent = selectedProtagonist
    ? `${persona.voice || persona.personality || ''} 回答会严格依据小说事实与可用记忆。`
    : SYSTEM_PERSONA.voice;
  if (input) {
    input.placeholder = selectedProtagonist
      ? `正在与${persona.name}对话……（Enter 发送，Shift+Enter 换行）`
      : '询问人物、事件、关系……（Enter 发送，Shift+Enter 换行）';
  }
  // 选角评估仅在研究者身份下可用
  const castingBtn = document.getElementById('castingBtn');
  if (castingBtn) castingBtn.style.display = selectedProtagonist ? 'none' : '';
}

function renderAssistantAvatarNode(node) {
  const persona = currentPersonaInfo();
  node.className = 'msg-avatar portrait-avatar assistant-avatar';
  node.style.backgroundImage = `url('${persona.asset}')`;
  node.title = selectedProtagonist ? `${persona.name} · AI 主人公` : '系统 · 研究者视角';
  node.textContent = '';
}

function refreshAssistantAvatars() {
  document.querySelectorAll('.assistant-avatar').forEach(renderAssistantAvatarNode);
}

// ── 会话列表 ───────────────────────────────────────────────
async function loadSessions() {
  const resp = await fetch('/api/sessions');
  const sessions = await resp.json();
  const list = document.getElementById('sessionList');
  list.innerHTML = '';

  if (isBatchMode) list.classList.add('batch-mode');
  else list.classList.remove('batch-mode');

  sessions.forEach(s => {
    const item = document.createElement('div');
    item.className = 'session-item' + (s.id === currentSessionId ? ' active' : '');
    item.dataset.id = s.id;

    const date = new Date(s.updated_at).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' });
    const checked = selectedIds.has(s.id) ? 'checked' : '';

    item.innerHTML = `
      <div class="session-check ${checked}" onclick="toggleSelect(event, ${s.id})">${checked ? '✓' : ''}</div>
      <span class="session-title">${escHtml(s.title)}</span>
      <span class="session-date">${date}</span>`;

    item.addEventListener('click', e => {
      if (!e.target.classList.contains('session-check')) loadSession(s.id);
    });
    list.appendChild(item);
  });

  const savedId = Number(localStorage.getItem('hlm-current-session-id') || 0);
  if (!currentSessionId && savedId && sessions.some(s => s.id === savedId)) {
    await loadSession(savedId);
  }
}

async function loadSession(id) {
  currentSessionId = id;
  localStorage.setItem('hlm-current-session-id', String(id));
  const resp = await fetch(`/api/sessions/${id}`);
  if (!resp.ok) {
    localStorage.removeItem('hlm-current-session-id');
    currentSessionId = null;
    return;
  }
  const data = await resp.json();
  renderMessages(data.messages);
  document.querySelectorAll('.session-item').forEach(el => {
    el.classList.toggle('active', parseInt(el.dataset.id) === id);
  });
  // 隐藏欢迎屏
  const wm = document.getElementById('welcomeMsg');
  if (wm) wm.remove();
}

function renderMessages(messages) {
  const container = document.getElementById('chatMessages');
  container.innerHTML = '';
  messages.forEach(m => appendMessage(m.role, m.content, false));
  container.scrollTop = container.scrollHeight;
}

// ── Markdown + Mermaid 渲染 ────────────────────────────────
// 初始化 mermaid（静默模式，避免控制台噪音）
mermaid.initialize({ startOnLoad: false, theme: 'base',
  themeVariables: { primaryColor: '#8b1a1a', edgeLabelBackground: '#f9f0e6' }
});

function renderMarkdown(text) {
  text = linkifyChapterRefs(text);
  // marked 解析 Markdown → HTML
  let html = marked.parse(text);
  // 将 ```mermaid 代码块转换为 mermaid 可识别的 <pre class="mermaid">
  html = html.replace(
    /<pre><code class="language-mermaid">([\s\S]*?)<\/code><\/pre>/gi,
    (_, code) => `<pre class="mermaid">${unescHtml(code)}</pre>`
  );
  return html;
}

function chapterRefToNumber(raw) {
  if (!raw) return null;
  if (/^\d+$/.test(raw)) return Number(raw);
  const m = { 零:0, 〇:0, 一:1, 二:2, 两:2, 三:3, 四:4, 五:5, 六:6, 七:7, 八:8, 九:9 };
  let s = raw.replace(/[第回]/g, '');
  if (s === '百二十' || s === '一百二十') return 120;
  let total = 0;
  if (s.includes('百')) {
    const parts = s.split('百');
    total += (m[parts[0]] || 1) * 100;
    s = parts[1] || '';
  }
  if (s.includes('十')) {
    const parts = s.split('十');
    total += (parts[0] ? (m[parts[0]] || 0) : 1) * 10;
    total += parts[1] ? (m[parts[1]] || 0) : 0;
  } else if (s) {
    total += m[s] || 0;
  }
  return total || null;
}

function linkifyChapterRefs(text) {
  return String(text).replace(
    /(^|[^\[])(第([0-9零〇一二两三四五六七八九十百]+)回(?:《[^》]+》)?)/g,
    (match, prefix, label, raw) => {
      const n = chapterRefToNumber(raw);
      if (!n) return match;
      return `${prefix}[${label}](/source/novel/${n})`;
    }
  );
}

function unescHtml(t) {
  return t.replace(/&amp;/g, '&').replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

function escHtml(t) {
  return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;')
                  .replace(/>/g, '&gt;');
}

async function runMermaidIn(el) {
  const nodes = el.querySelectorAll('pre.mermaid');
  if (nodes.length) await mermaid.run({ nodes });
}

// ── 消息渲染 ───────────────────────────────────────────────
function appendMessage(role, content, scroll = true) {
  const wm = document.getElementById('welcomeMsg');
  if (wm) wm.remove();

  const container = document.getElementById('chatMessages');
  const div = document.createElement('div');
  div.className = `msg ${role}`;
  div.innerHTML = `
    ${role === 'user' ? '<div class="msg-avatar">问</div>' : '<div class="msg-avatar assistant-avatar"></div>'}
    <div class="msg-bubble"></div>`;
  if (role === 'assistant') renderAssistantAvatarNode(div.querySelector('.assistant-avatar'));

  const bubble = div.querySelector('.msg-bubble');
  if (role === 'assistant' && content) {
    bubble.innerHTML = renderMarkdown(content);
    runMermaidIn(bubble);
  } else {
    bubble.textContent = content;
  }

  container.appendChild(div);
  if (scroll) container.scrollTop = container.scrollHeight;
  return bubble;
}

// ── 新建会话 ────────────────────────────────────────────────
async function newSession() {
  const resp = await fetch('/api/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: '新会话' })
  });
  const s = await resp.json();
  currentSessionId = s.id;
  localStorage.setItem('hlm-current-session-id', String(s.id));
  document.getElementById('chatMessages').innerHTML = `
    <div class="welcome-msg" id="welcomeMsg">
      <h2>新会话</h2><p>请输入你的问题</p>
    </div>`;
  await loadSessions();
  document.getElementById('chatInput').focus();
}

// ── 发送消息（SSE 流式）─────────────────────────────────────
async function sendMessage(options = {}) {
  if (isStreaming) return;
  if (!currentSessionId) await newSession();

  const input = document.getElementById('chatInput');
  const text = (options.text ?? input.value).trim();
  if (!text) return;

  if (options.text === undefined) {
    input.value = '';
    input.style.height = 'auto';
  }
  isStreaming = true;
  document.getElementById('sendBtn').disabled = true;
  const imageBtn = document.getElementById('conversationImageBtn');
  if (imageBtn) imageBtn.disabled = true;

  appendMessage('user', text);
  const bubble = appendMessage('assistant', '');
  bubble.innerHTML = '<span style="color:var(--text-muted);font-size:12px">思考中…</span>';

  try {
    const resp = await fetch('/api/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session_id: currentSessionId,
        message: text,
        protagonist: options.protagonistOverride !== undefined
          ? (options.protagonistOverride || null)
          : (selectedProtagonist || null)
      })
    });

    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);

    const reader = resp.body.getReader();
    const dec = new TextDecoder();
    let full = '';
    bubble.innerHTML = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const raw = dec.decode(value);
      const lines = raw.split('\n').filter(l => l.startsWith('data: '));
      for (const line of lines) {
        try {
          const d = JSON.parse(line.slice(6));
          if (d.error) {
            bubble.innerHTML = `<span style="color:var(--accent-red-light)">${escHtml(d.error)}</span>`;
            break;
          }
          if (d.content) {
            full += d.content;
            // 流式过程：纯文本预览（安全、无乱码）
            bubble.textContent = full;
            document.getElementById('chatMessages').scrollTop = 999999;
            highlightMentioned(d.content);
          }
          if (d.done) {
            // 完成后一次性渲染 Markdown + Mermaid
            bubble.innerHTML = renderMarkdown(full);
            await runMermaidIn(bubble);
            document.getElementById('chatMessages').scrollTop = 999999;
            loadSessions();
          }
        } catch (_) {}
      }
    }
  } catch (err) {
    bubble.innerHTML = `<span style="color:var(--accent-red-light)">连接失败，请检查设置（${escHtml(err.message)}）</span>`;
  }

  isStreaming = false;
  document.getElementById('sendBtn').disabled = false;
  if (imageBtn) imageBtn.disabled = false;
  document.getElementById('chatInput').focus();
}

// 检测内容中的人物名并高亮图谱节点
const CHAR_NAMES = ['贾宝玉','林黛玉','薛宝钗','王熙凤','贾母','贾政','贾琏',
  '史湘云','妙玉','贾探春','晴雯','袭人','贾迎春','贾惜春','秦可卿',
  '贾元春','李纨','薛蟠','平儿','鸳鸯'];

function highlightMentioned(text) {
  CHAR_NAMES.forEach(name => {
    if (text.includes(name) && typeof highlightCharacter === 'function') {
      highlightCharacter(name);
    }
  });
}

// ── 键盘 / 输入框 ──────────────────────────────────────────
function handleKey(e) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
}

function autoResize(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 120) + 'px';
}

// ── 批量操作 ───────────────────────────────────────────────
function toggleBatch() {
  isBatchMode = !isBatchMode;
  selectedIds.clear();
  const btn = document.getElementById('batchToggle');
  btn.classList.toggle('active', isBatchMode);
  document.getElementById('batchActions').classList.toggle('visible', isBatchMode);
  loadSessions();
}

function toggleSelect(event, id) {
  event.stopPropagation();
  if (selectedIds.has(id)) selectedIds.delete(id);
  else selectedIds.add(id);
  loadSessions();
}

async function batchDelete() {
  if (!selectedIds.size) return alert('请先选择会话');
  if (!confirm(`确认删除 ${selectedIds.size} 个会话？\n此操作同时清理知识库中的相关记录，不可恢复。`)) return;

  await fetch('/api/sessions/batch-delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: [...selectedIds] })
  });

  if (selectedIds.has(currentSessionId)) {
    currentSessionId = null;
    localStorage.removeItem('hlm-current-session-id');
    document.getElementById('chatMessages').innerHTML = `
      <div class="welcome-msg" id="welcomeMsg">
        <h2>红　楼　梦</h2><p>会话已删除，请新建会话</p>
      </div>`;
  }
  selectedIds.clear();
  if (isBatchMode) toggleBatch();
  else loadSessions();
}

async function batchExport(format) {
  if (!selectedIds.size) return alert('请先选择会话');
  const resp = await fetch('/api/sessions/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: [...selectedIds], format })
  });
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `hlm_sessions.${format === 'markdown' ? 'md' : 'json'}`;
  a.click();
  URL.revokeObjectURL(url);
}

// ── 原文浮层：保留当前对话，不整页跳转 ─────────────────────
function openSourceReader(url) {
  const overlay = document.getElementById('sourceOverlay');
  const frame = document.getElementById('sourceFrame');
  const openNew = document.getElementById('sourceOpenNew');
  if (!overlay || !frame) {
    window.open(url, '_blank', 'noopener');
    return;
  }

  const absolute = new URL(url, window.location.origin);
  openNew.href = absolute.pathname;
  absolute.searchParams.set('embed', '1');
  frame.src = absolute.pathname + absolute.search;
  overlay.classList.add('open');
}

function closeSourceReader() {
  const overlay = document.getElementById('sourceOverlay');
  const frame = document.getElementById('sourceFrame');
  if (overlay) overlay.classList.remove('open');
  if (frame) frame.src = 'about:blank';
}

function handleSourceOverlayClick(e) {
  if (e.target === document.getElementById('sourceOverlay')) closeSourceReader();
}

document.addEventListener('click', (e) => {
  const link = e.target.closest('a[href^="/source/novel/"], a[href*="/source/novel/"]');
  if (!link) return;
  const href = link.getAttribute('href') || '';
  const url = new URL(href, window.location.origin);
  if (url.origin !== window.location.origin || !url.pathname.startsWith('/source/novel/')) return;
  e.preventDefault();
  openSourceReader(url.pathname);
});

// ── 图谱节点点击触发对话 ───────────────────────────────────
window.startChatWithCharacter = async function(name, mode = 'analyze') {
  if (!currentSessionId) await newSession();
  if (mode === 'dialogue' && protagonistsByName.has(name)) {
    selectProtagonist(name);
    await sendMessage({
      text: `我想和你对话。请以${name}的身份，结合你在《红楼梦》中的具体处境，先和我说一句开场。`
    });
    return;
  }
  selectProtagonist('');
  await sendMessage({
    text: `请深入分析《红楼梦》中${name}这个人物：性格特点、命运走向，以及在重要事件中的表现和深层动机。回答中如引用原文，请给出可点击的原文链接。`,
    protagonistOverride: ''
  });
};

function closeCharacterActionMenu() {
  const old = document.getElementById('characterActionMenu');
  if (old) old.remove();
}

window.openCharacterActionMenu = async function(name, x, y) {
  if (!protagonistsByName.size) await loadProtagonistSelector();
  closeCharacterActionMenu();
  const canDialogue = protagonistsByName.has(name);
  const menu = document.createElement('div');
  menu.id = 'characterActionMenu';
  menu.className = 'character-action-menu';
  const p = protagonistsByName.get(name);
  menu.innerHTML = `
    <div class="char-menu-title">${escHtml(name)}</div>
    <button type="button" data-action="analyze">分析人物</button>
    <button type="button" data-action="dialogue" ${canDialogue ? '' : 'disabled'}>
      ${canDialogue ? '切换并对话' : '未配置 AI 主人公'}
    </button>
    <button type="button" data-action="image">生成人物画像</button>
    ${canDialogue ? `<div class="char-menu-hint">${escHtml(p.voice || '')}</div>` : ''}
  `;
  document.body.appendChild(menu);
  const rect = menu.getBoundingClientRect();
  menu.style.left = `${Math.min(x + 12, window.innerWidth - rect.width - 12)}px`;
  menu.style.top = `${Math.min(y + 12, window.innerHeight - rect.height - 12)}px`;
  menu.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn || btn.disabled) return;
    const action = btn.dataset.action;
    closeCharacterActionMenu();
    if (action === 'image') {
      if (window.generateImageForCharacter) {
        await window.generateImageForCharacter(name);
      }
      return;
    }
    await window.startChatWithCharacter(name, action === 'dialogue' ? 'dialogue' : 'analyze');
  });
};

document.addEventListener('click', (e) => {
  const menu = document.getElementById('characterActionMenu');
  if (menu && !menu.contains(e.target) && !e.target.closest('#graph-svg')) {
    closeCharacterActionMenu();
  }
});

// ── 启动 ────────────────────────────────────────────────────
window.addEventListener('load', () => {
  loadProtagonistSelector().then(loadSessions);
  updateProtagonistUI();
});
