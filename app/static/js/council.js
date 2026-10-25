// ── 议事厅 ─────────────────────────────────────────────────
let councilTemplates = [];
let councilParticipants = [];
let councilActiveCards = new Map();
let councilScrollFrame = null;

async function ensureCouncilData() {
  if (councilTemplates.length) return;
  const resp = await fetch('/api/council/templates');
  const data = await resp.json();
  councilTemplates = data.templates || [];
  councilParticipants = data.participants || [];
  renderCouncilTemplates();
}

function renderCouncilTemplates() {
  const select = document.getElementById('topicTemplateSelect');
  if (!select) return;
  select.innerHTML = '';
  councilTemplates.forEach(t => {
    const opt = document.createElement('option');
    opt.value = t.id;
    opt.textContent = `${t.title} · 第${t.chapter}回`;
    select.appendChild(opt);
  });
  const custom = document.createElement('option');
  custom.value = '__custom__';
  custom.textContent = '自拟议题';
  select.appendChild(custom);
  selectCouncilTemplate(select.value);
}

function selectCouncilTemplate(id) {
  const input = document.getElementById('customTopicInput');
  const topicBox = document.getElementById('councilTopic');
  const t = councilTemplates.find(item => item.id === id);
  if (input && t) input.value = '';
  if (topicBox) {
    topicBox.textContent = t ? t.prompt : '请输入自拟议题。';
  }
}

async function openCouncil() {
  await ensureCouncilData();
  document.getElementById('councilOverlay').classList.add('open');
  renderCouncilIdleParticipants();
}

function closeCouncil() {
  document.getElementById('councilOverlay').classList.remove('open');
}

function handleCouncilOverlayClick(e) {
  if (e.target === document.getElementById('councilOverlay')) closeCouncil();
}

function renderCouncilIdleParticipants() {
  const box = document.getElementById('councilParticipants');
  if (!box || box.children.length) return;
  box.innerHTML = councilParticipants.map(p => `
    <article class="council-card idle">
      <div class="council-avatar" style="background-image:url('${p.asset}')"></div>
      <div>
        <strong>${escHtml(p.name)}</strong>
        <span>${escHtml(p.role || '')}</span>
        <p>${escHtml(p.voice || p.personality || '')}</p>
      </div>
    </article>
  `).join('');
}

async function runCouncil() {
  const btn = document.getElementById('councilRunBtn');
  const select = document.getElementById('topicTemplateSelect');
  const input = document.getElementById('customTopicInput');
  const roundsInput = document.getElementById('councilRoundsInput');
  const customTopic = (input.value || '').trim();
  const templateId = select.value === '__custom__' ? null : select.value;
  const rounds = Math.max(1, Math.min(8, Number(roundsInput.value || 3)));

  btn.disabled = true;
  btn.textContent = '议中…';
  councilActiveCards = new Map();
  document.getElementById('councilParticipants').innerHTML =
    '<div class="council-loading">众人入席，正在准备第一轮发言…</div>';
  document.getElementById('councilConclusion').innerHTML = '';

  try {
    const resp = await fetch('/api/council/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic_id: customTopic ? null : templateId,
        custom_topic: customTopic,
        rounds
      })
    });

    if (!resp.ok || !resp.body) throw new Error(`HTTP ${resp.status}`);

    const reader = resp.body.getReader();
    const dec = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += dec.decode(value, { stream: true });
      const events = buffer.split('\n\n');
      buffer = events.pop() || '';
      for (const raw of events) {
        const line = raw.split('\n').find(l => l.startsWith('data: '));
        if (!line) continue;
        const data = JSON.parse(line.slice(6));
        await handleCouncilStreamEvent(data);
      }
    }
  } catch (err) {
    document.getElementById('councilParticipants').innerHTML =
      `<div class="council-loading error">议事厅连接失败：${escHtml(err.message)}</div>`;
  } finally {
    btn.disabled = false;
    btn.textContent = '开议';
  }
}

async function handleCouncilStreamEvent(data) {
  if (data.type === 'start') {
    const topicBox = document.getElementById('councilTopic');
    topicBox.textContent = `${data.prompt || data.topic}（${data.rounds} 轮）`;
    document.getElementById('councilParticipants').innerHTML = '';
    document.getElementById('councilConclusion').innerHTML = '';
    return;
  }

  if (data.type === 'round_start') {
    appendCouncilRoundHeader(data.round, data.rounds);
    return;
  }

  if (data.type === 'speech_start') {
    createCouncilSpeechCard(data);
    return;
  }

  if (data.type === 'speech_delta') {
    const card = councilActiveCards.get(data.id);
    if (card) {
      card.raw += data.content || '';
      card.body.textContent = card.raw;
      card.body.closest('.council-card').classList.add('streaming');
      scrollCouncilToElement(card.el);
    }
    return;
  }

  if (data.type === 'speech_done') {
    const card = councilActiveCards.get(data.id);
    if (card) {
      card.raw = data.content || card.raw;
      card.body.innerHTML = renderMarkdown(card.raw);
      await runMermaidIn(card.body);
      card.body.closest('.council-card').classList.remove('streaming');
      scrollCouncilToElement(card.el);
    }
    return;
  }

  if (data.type === 'conclusion_start') {
    createCouncilConclusion(data);
    return;
  }

  if (data.type === 'conclusion_delta') {
    const body = document.querySelector('#councilConclusion .council-final-body');
    if (body) {
      body.dataset.raw = (body.dataset.raw || '') + (data.content || '');
      body.textContent = body.dataset.raw;
      scrollCouncilToElement(body.closest('.council-conclusion'));
    }
    return;
  }

  if (data.type === 'conclusion_done') {
    const body = document.querySelector('#councilConclusion .council-final-body');
    if (body) {
      body.dataset.raw = data.content || body.dataset.raw || '';
      body.innerHTML = renderMarkdown(body.dataset.raw);
      await runMermaidIn(body);
      scrollCouncilToElement(body.closest('.council-conclusion'));
    }
    return;
  }

  if (data.type === 'error') {
    throw new Error(data.error || '议事厅异常');
  }
}

function appendCouncilRoundHeader(round, rounds) {
  const box = document.getElementById('councilParticipants');
  const h = document.createElement('div');
  h.className = 'council-round-header';
  h.textContent = `第 ${round} / ${rounds} 轮`;
  box.appendChild(h);
  scrollCouncilToElement(h);
}

function createCouncilSpeechCard(data) {
  const box = document.getElementById('councilParticipants');
  const article = document.createElement('article');
  article.className = 'council-card speech streaming';
  article.innerHTML = `
    <div class="council-avatar" style="background-image:url('${data.avatar || ''}')"></div>
    <div>
      <strong>${escHtml(data.speaker || '')}</strong>
      <span>第${data.round}轮 · ${escHtml(data.family || '')} · ${escHtml(data.role || '')}</span>
      <div class="council-speech-body"></div>
    </div>
  `;
  box.appendChild(article);
  councilActiveCards.set(data.id, {
    raw: '',
    el: article,
    body: article.querySelector('.council-speech-body')
  });
  scrollCouncilToElement(article);
}

function createCouncilConclusion(data) {
  const conclusionBox = document.getElementById('councilConclusion');
  conclusionBox.innerHTML = `
    <div class="council-final-avatar" style="background-image:url('${data.avatar || ''}')"></div>
    <div>
      <span>贾母最后结论</span>
      <div class="council-final-body"></div>
    </div>
  `;
  scrollCouncilToElement(conclusionBox);
}

function scrollCouncilToBottom() {
  const box = document.getElementById('councilParticipants');
  if (box) box.scrollTop = box.scrollHeight;
}

function scrollCouncilToElement(el) {
  if (!el) {
    scrollCouncilToBottom();
    return;
  }
  if (councilScrollFrame) cancelAnimationFrame(councilScrollFrame);
  councilScrollFrame = requestAnimationFrame(() => {
    const box = document.getElementById('councilParticipants');
    if (box && box.contains(el)) {
      const nextTop = el.offsetTop + el.offsetHeight - box.clientHeight + 18;
      box.scrollTop = Math.max(0, nextTop);
    } else {
      el.scrollIntoView({ block: 'end', behavior: 'smooth' });
    }
    councilScrollFrame = null;
  });
}

function renderCouncilResult(data) {
  const topicBox = document.getElementById('councilTopic');
  const participantBox = document.getElementById('councilParticipants');
  const conclusionBox = document.getElementById('councilConclusion');

  topicBox.textContent = data.prompt || data.topic;
  participantBox.innerHTML = (data.participants || []).map(p => `
    <article class="council-card">
      <div class="council-avatar" style="background-image:url('${p.avatar}')"></div>
      <div>
        <strong>${escHtml(p.name)}</strong>
        <span>${escHtml(p.family || '')} · ${escHtml(p.role || '')}</span>
        <p>${escHtml(p.stance)}</p>
      </div>
    </article>
  `).join('');

  const c = data.conclusion || {};
  conclusionBox.innerHTML = `
    <div class="council-final-avatar" style="background-image:url('${c.avatar || ''}')"></div>
    <div>
      <span>贾母最后结论</span>
      <p>${escHtml(c.content || '')}</p>
    </div>
  `;
}
