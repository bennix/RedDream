// ── 设置页面 ────────────────────────────────────────────────
let cfg = {};

async function openSettings() {
  const resp = await fetch('/api/settings');
  cfg = await resp.json();
  renderKeyHint();
  document.getElementById('apiKeyInput').value = '';
  renderModels(cfg.models, cfg.active_model);
  renderImageModels(cfg.image_models || [], cfg.active_image_model);
  renderVideoModels(cfg.video_models || [], cfg.active_video_model);
  renderEmbeddingModels(cfg.embedding_models || [], cfg.active_embedding_model);
  renderEmbeddingStatus(cfg.embedding_status || {});
  renderImageStyles(cfg.image_styles || [], cfg.image_style);
  const imageHint = document.getElementById('imageTestHint');
  if (imageHint) imageHint.textContent = '';
  const keyTestHint = document.getElementById('keyTestHint');
  if (keyTestHint) keyTestHint.textContent = '';
  const modelTestHint = document.getElementById('modelTestHint');
  if (modelTestHint) modelTestHint.textContent = '';
  document.getElementById('settingsOverlay').classList.add('open');
  refreshNetwork(false);
}

async function refreshNetwork(force) {
  const hint = document.getElementById('networkHint');
  const btn = document.getElementById('detectNetworkBtn');
  if (hint) hint.textContent = '正在检测代理…';
  if (btn) btn.disabled = true;
  try {
    const resp = await fetch(force ? '/api/network/detect' : '/api/network', force ? { method: 'POST' } : undefined);
    const result = await resp.json();
    if (hint) hint.textContent = result.message || '网络检测没有返回结果';
  } catch (err) {
    if (hint) hint.textContent = `网络检测失败：${err.message}`;
  } finally {
    if (btn) btn.disabled = false;
  }
}

function detectNetwork() {
  return refreshNetwork(true);
}

function renderKeyHint() {
  const hint = document.getElementById('keyHint');
  const notice = document.getElementById('inviteNotice');
  if (notice) notice.hidden = !!cfg.has_api_key;
  if (!hint) return;
  if (cfg.has_api_key) {
    hint.textContent = `当前：${cfg.api_key_masked}`;
    return;
  }
  const url = cfg.invite_url || 'https://zenmux.ai/invite/GBQMC5';
  const code = cfg.invite_code || 'GBQMC5';
  hint.innerHTML = `尚未设置 API Key。<a class="invite-link" href="${url}" target="_blank" rel="noreferrer">用邀请码 ${code} 开通</a>`;
}

function renderModels(models, active) {
  const list = document.getElementById('modelList');
  list.innerHTML = '';
  models.forEach(m => {
    const item = document.createElement('div');
    item.className = 'model-item' + (m === active ? ' selected' : '');
    item.innerHTML = `
      <div class="radio"></div>
      <span class="model-name">${m}</span>
      <button class="btn-rm-model" onclick="removeModel(event,'${m}')">×</button>`;
    item.addEventListener('click', e => {
      if (!e.target.classList.contains('btn-rm-model')) selectModel(m);
    });
    list.appendChild(item);
  });
}

function selectModel(name) {
  cfg.active_model = name;
  renderModels(cfg.models, name);
}

function removeModel(event, name) {
  event.stopPropagation();
  if (cfg.models.length <= 1) return alert('至少保留一个模型');
  cfg.models = cfg.models.filter(m => m !== name);
  if (cfg.active_model === name) cfg.active_model = cfg.models[0];
  renderModels(cfg.models, cfg.active_model);
}

function askText(message, placeholder) {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'prompt-overlay';
    overlay.innerHTML = `
      <form class="prompt-box">
        <p class="prompt-label"></p>
        <input class="form-input" type="text" autocomplete="off" spellcheck="false">
        <div class="prompt-actions">
          <button type="button" class="btn-prompt-cancel">取消</button>
          <button type="submit" class="btn-save">确定</button>
        </div>
      </form>`;
    const label = overlay.querySelector('.prompt-label');
    const input = overlay.querySelector('input');
    label.textContent = message;
    input.placeholder = placeholder || '';
    const finish = (value) => {
      document.removeEventListener('keydown', onKey);
      overlay.remove();
      resolve(value);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') finish(null);
    };
    overlay.querySelector('form').addEventListener('submit', (event) => {
      event.preventDefault();
      finish(input.value);
    });
    overlay.querySelector('.btn-prompt-cancel').addEventListener('click', () => finish(null));
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) finish(null);
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(overlay);
    input.focus();
  });
}

async function addModel() {
  const name = await askText('输入模型 ID', 'anthropic/claude-opus-4.6');
  if (!name || !name.trim()) return;
  const trimmed = name.trim();
  if (cfg.models.includes(trimmed)) return alert('该模型已存在');
  cfg.models.push(trimmed);
  renderModels(cfg.models, cfg.active_model);
}

function renderImageModels(models, active) {
  const list = document.getElementById('imageModelList');
  if (!list) return;
  list.innerHTML = '';
  models.forEach(m => {
    const item = document.createElement('div');
    item.className = 'model-item' + (m === active ? ' selected' : '');
    item.innerHTML = `
      <div class="radio"></div>
      <span class="model-name">${m}</span>
      <button class="btn-rm-model" type="button">×</button>`;
    item.addEventListener('click', e => {
      if (e.target.classList.contains('btn-rm-model')) {
        removeImageModel(e, m);
      } else {
        selectImageModel(m);
      }
    });
    list.appendChild(item);
  });
}

function selectImageModel(name) {
  cfg.active_image_model = name;
  renderImageModels(cfg.image_models || [], name);
}

function removeImageModel(event, name) {
  event.stopPropagation();
  if ((cfg.image_models || []).length <= 1) return alert('至少保留一个绘图模型');
  cfg.image_models = cfg.image_models.filter(m => m !== name);
  if (cfg.active_image_model === name) cfg.active_image_model = cfg.image_models[0];
  renderImageModels(cfg.image_models, cfg.active_image_model);
}

async function addImageModel() {
  const name = await askText('输入绘图模型 ID', 'openai/gpt-image-2');
  if (!name || !name.trim()) return;
  const trimmed = name.trim();
  cfg.image_models = cfg.image_models || [];
  if (cfg.image_models.includes(trimmed)) return alert('该绘图模型已存在');
  cfg.image_models.push(trimmed);
  cfg.active_image_model = trimmed;
  renderImageModels(cfg.image_models, cfg.active_image_model);
}

function renderVideoModels(models, active) {
  const list = document.getElementById('videoModelList');
  if (!list) return;
  list.innerHTML = '';
  models.forEach(m => {
    const item = document.createElement('div');
    item.className = 'model-item' + (m === active ? ' selected' : '');
    item.innerHTML = `
      <div class="radio"></div>
      <span class="model-name">${m}</span>
      <button class="btn-rm-model" type="button">×</button>`;
    item.addEventListener('click', e => {
      if (e.target.classList.contains('btn-rm-model')) {
        removeVideoModel(e, m);
      } else {
        selectVideoModel(m);
      }
    });
    list.appendChild(item);
  });
}

function selectVideoModel(name) {
  cfg.active_video_model = name;
  renderVideoModels(cfg.video_models || [], name);
}

function removeVideoModel(event, name) {
  event.stopPropagation();
  if ((cfg.video_models || []).length <= 1) return alert('至少保留一个视频模型');
  cfg.video_models = cfg.video_models.filter(m => m !== name);
  if (cfg.active_video_model === name) cfg.active_video_model = cfg.video_models[0];
  renderVideoModels(cfg.video_models, cfg.active_video_model);
}

async function addVideoModel() {
  const name = await askText('输入视频模型 ID', 'google/veo-3.1-generate-001');
  if (!name || !name.trim()) return;
  const trimmed = name.trim();
  cfg.video_models = cfg.video_models || [];
  if (cfg.video_models.includes(trimmed)) return alert('该视频模型已存在');
  cfg.video_models.push(trimmed);
  cfg.active_video_model = trimmed;
  renderVideoModels(cfg.video_models, cfg.active_video_model);
}

function embeddingLabel(name) {
  if (name === 'local/paraphrase-multilingual-MiniLM-L12-v2') return '本地 MiniLM · 384维';
  return name;
}

function renderEmbeddingModels(models, active) {
  const list = document.getElementById('embeddingModelList');
  if (!list) return;
  list.innerHTML = '';
  models.forEach(m => {
    const item = document.createElement('div');
    item.className = 'model-item' + (m === active ? ' selected' : '');
    item.innerHTML = `
      <div class="radio"></div>
      <span class="model-name">${embeddingLabel(m)}</span>
      <button class="btn-rm-model" type="button">×</button>`;
    item.addEventListener('click', e => {
      if (e.target.classList.contains('btn-rm-model')) removeEmbeddingModel(e, m);
      else selectEmbeddingModel(m);
    });
    list.appendChild(item);
  });
}

function selectEmbeddingModel(name) {
  cfg.active_embedding_model = name;
  renderEmbeddingModels(cfg.embedding_models || [], name);
}

function removeEmbeddingModel(event, name) {
  event.stopPropagation();
  if ((cfg.embedding_models || []).length <= 1) return alert('至少保留一个嵌入模型');
  cfg.embedding_models = cfg.embedding_models.filter(m => m !== name);
  if (cfg.active_embedding_model === name) cfg.active_embedding_model = cfg.embedding_models[0];
  renderEmbeddingModels(cfg.embedding_models, cfg.active_embedding_model);
}

async function addEmbeddingModel() {
  const name = await askText('输入嵌入模型 ID', 'openai/text-embedding-3-large');
  if (!name || !name.trim()) return;
  const trimmed = name.trim();
  cfg.embedding_models = cfg.embedding_models || [];
  if (cfg.embedding_models.includes(trimmed)) return alert('该嵌入模型已存在');
  cfg.embedding_models.push(trimmed);
  cfg.active_embedding_model = trimmed;
  renderEmbeddingModels(cfg.embedding_models, cfg.active_embedding_model);
}

function renderEmbeddingStatus(status) {
  const hint = document.getElementById('embeddingHint');
  const btn = document.getElementById('downloadWeightsBtn');
  if (hint) hint.textContent = status.message || '';
  if (!btn) return;
  const busy = status.state === 'downloading';
  const done = status.state === 'ready';
  btn.disabled = busy || done;
  btn.textContent = done
    ? '本地查询权重已就绪'
    : busy
      ? '正在从镜像下载…'
      : '从镜像下载本地查询权重（约 118MB）';
}

async function downloadLocalWeights() {
  const hint = document.getElementById('embeddingHint');
  if (hint) hint.textContent = '开始从 hf-mirror.com 下载查询权重…';
  await fetch('/api/embeddings/download', { method: 'POST' });
  const timer = setInterval(async () => {
    const status = await fetch('/api/embeddings/status').then(r => r.json());
    renderEmbeddingStatus(status);
    if (status.state !== 'downloading') clearInterval(timer);
  }, 800);
}

function renderImageStyles(styles, active) {
  const select = document.getElementById('imageStyleSelect');
  if (!select) return;
  select.innerHTML = '';
  styles.forEach(s => {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = s.label;
    select.appendChild(opt);
  });
  select.value = active || (styles[0] && styles[0].id) || '';
  select.onchange = () => { cfg.image_style = select.value; };
}

function typedApiKey() {
  return document.getElementById('apiKeyInput').value.trim() || undefined;
}

async function postCheck(path, extra) {
  const resp = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ api_key: typedApiKey(), ...extra })
  });
  const result = await resp.json().catch(() => ({}));
  if (!resp.ok || result.success === false) throw new Error(result.error || `HTTP ${resp.status}`);
  return result;
}

async function testApiKey() {
  const hint = document.getElementById('keyTestHint');
  const btn = document.getElementById('testKeyBtn');
  if (hint) hint.textContent = '正在测试 API Key，会发起一次极短对话…';
  if (btn) btn.disabled = true;
  try {
    const result = await postCheck('/api/settings/test-key', { model: cfg.active_model });
    if (hint) {
      hint.textContent = result.model_ok
        ? `API Key 可用。${result.model} 回复「${result.reply}」，用时 ${result.ms} ms`
        : `API Key 可用，但当前模型不可用：${result.detail}`;
    }
  } catch (err) {
    if (hint) hint.textContent = `测试失败：${err.message}`;
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function testChatModel() {
  const hint = document.getElementById('modelTestHint');
  const btn = document.getElementById('testModelBtn');
  const model = cfg.active_model;
  if (!model) return alert('请先选择一个模型');
  if (hint) hint.textContent = `正在测试 ${model}，会消耗少量 token…`;
  if (btn) btn.disabled = true;
  try {
    const result = await postCheck('/api/settings/test-model', { model });
    if (hint) hint.textContent = `${result.model} 可用，回复「${result.reply}」，用时 ${result.ms} ms`;
  } catch (err) {
    if (hint) hint.textContent = `测试失败：${err.message}`;
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function testImageModel() {
  const hint = document.getElementById('imageTestHint');
  const styleSelect = document.getElementById('imageStyleSelect');
  if (hint) hint.textContent = '正在测试，会消耗一次绘图调用…';
  try {
    const resp = await fetch('/api/images/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: cfg.active_image_model,
        style: styleSelect ? styleSelect.value : cfg.image_style,
        api_key: document.getElementById('apiKeyInput').value.trim() || undefined
      })
    });
    const result = await resp.json();
    if (!resp.ok || !result.success) throw new Error(result.error || `HTTP ${resp.status}`);
    if (hint) hint.textContent = `测试成功：${result.model}`;
    if (window.showGeneratedImage) {
      window.showGeneratedImage({
        character: '林黛玉',
        image: result.image,
        prompt: result.prompt,
        model: result.model,
        style: result.style
      });
    }
  } catch (err) {
    if (hint) hint.textContent = `测试失败：${err.message}`;
  }
}

async function saveSettings() {
  const apiKey = document.getElementById('apiKeyInput').value.trim();
  const styleSelect = document.getElementById('imageStyleSelect');
  const payload = {
    models: cfg.models,
    active_model: cfg.active_model,
    image_models: cfg.image_models,
    active_image_model: cfg.active_image_model,
    video_models: cfg.video_models,
    active_video_model: cfg.active_video_model,
    embedding_models: cfg.embedding_models,
    active_embedding_model: cfg.active_embedding_model,
    image_style: styleSelect ? styleSelect.value : cfg.image_style
  };
  if (apiKey) payload.api_key = apiKey;

  const resp = await fetch('/api/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await resp.json();
  if (result.success) {
    closeSettings();
  }
}

function closeSettings() {
  document.getElementById('settingsOverlay').classList.remove('open');
}

function handleOverlayClick(e) {
  if (e.target === document.getElementById('settingsOverlay')) closeSettings();
}

fetch('/api/settings').then((resp) => resp.json()).then((data) => {
  cfg = data;
  renderKeyHint();
}).catch(() => {});

fetch('/api/network').catch(() => {});
