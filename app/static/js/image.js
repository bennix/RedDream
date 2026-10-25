// ── AI 绘图查看器 ──────────────────────────────────────────
let generatedImageState = {
  character: '',
  title: '',
  src: '',
  prompt: '',
  model: '',
  style: '',
  scale: 1,
  x: 0,
  y: 0,
  dragging: false,
  startX: 0,
  startY: 0,
  baseX: 0,
  baseY: 0
};

let generatedVideoState = {
  jobId: '',
  timer: null,
  src: '',
  showingVideo: false
};

function imageEscHtml(t) {
  return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;')
                  .replace(/>/g, '&gt;');
}

function imageStyleLabel(style) {
  const map = { gongbi: '工笔', realistic: '写实', guofeng: '国风' };
  return map[style] || style || '';
}

function setImagePromptText(text, openPanel = false) {
  const prompt = document.getElementById('imagePromptText');
  const panel = document.querySelector('.image-prompt-panel');
  if (prompt) prompt.textContent = text || '';
  if (panel && openPanel) panel.open = true;
}

function applyGeneratedImageTransform() {
  const img = document.getElementById('generatedImage');
  if (!img) return;
  img.style.transform = `translate(${generatedImageState.x}px, ${generatedImageState.y}px) scale(${generatedImageState.scale})`;
}

function resetGeneratedImageView() {
  generatedImageState.scale = 1;
  generatedImageState.x = 0;
  generatedImageState.y = 0;
  applyGeneratedImageTransform();
}

function zoomGeneratedImage(factor) {
  generatedImageState.scale = Math.max(0.25, Math.min(5, generatedImageState.scale * factor));
  applyGeneratedImageTransform();
}

function openImageViewerLoading(titleText, loadingText) {
  const overlay = document.getElementById('imageOverlay');
  const title = document.getElementById('imageModalTitle');
  const meta = document.getElementById('imageModalMeta');
  const loading = document.getElementById('imageLoading');
  const img = document.getElementById('generatedImage');
  if (title) title.textContent = titleText || 'AI 绘图';
  if (meta) meta.textContent = '';
  setImagePromptText('');
  if (loading) {
    loading.textContent = loadingText || '正在生成图像…';
    loading.style.display = 'block';
  }
  if (img) {
    img.removeAttribute('src');
    img.style.display = 'none';
  }
  resetGeneratedVideo();
  resetGeneratedImageView();
  if (overlay) overlay.classList.add('open');
}

window.showGeneratedImage = function(result) {
  const overlay = document.getElementById('imageOverlay');
  const title = document.getElementById('imageModalTitle');
  const meta = document.getElementById('imageModalMeta');
  const loading = document.getElementById('imageLoading');
  const img = document.getElementById('generatedImage');
  const prompt = document.getElementById('imagePromptText');

  generatedImageState.character = result.character || '红楼梦人物';
  generatedImageState.title = result.title || `${generatedImageState.character} · AI 绘图`;
  generatedImageState.src = result.image || '';
  generatedImageState.prompt = result.prompt || '';
  generatedImageState.model = result.model || '';
  generatedImageState.style = result.style || '';

  if (title) title.textContent = generatedImageState.title;
  if (meta) {
    meta.textContent = `${generatedImageState.model} · ${imageStyleLabel(generatedImageState.style)}`;
  }
  setImagePromptText(generatedImageState.prompt);
  if (loading) loading.style.display = 'none';
  if (img) {
    img.src = generatedImageState.src;
    img.style.display = 'block';
  }
  resetGeneratedVideo();
  showVideoBar();
  resetGeneratedImageView();
  if (overlay) overlay.classList.add('open');
};

// ── 图生视频 ──────────────────────────────────────────────
function resetGeneratedVideo() {
  if (generatedVideoState.timer) {
    clearInterval(generatedVideoState.timer);
    generatedVideoState.timer = null;
  }
  generatedVideoState.jobId = '';
  generatedVideoState.src = '';
  generatedVideoState.showingVideo = false;
  const video = document.getElementById('generatedVideo');
  if (video) {
    video.pause();
    video.removeAttribute('src');
    video.style.display = 'none';
  }
  const bar = document.getElementById('videoBar');
  if (bar) bar.style.display = 'none';
  const status = document.getElementById('videoStatus');
  if (status) status.textContent = '';
  const genBtn = document.getElementById('videoGenerateBtn');
  if (genBtn) genBtn.disabled = false;
  const toggleBtn = document.getElementById('videoToggleBtn');
  if (toggleBtn) toggleBtn.style.display = 'none';
  const saveBtn = document.getElementById('videoSaveBtn');
  if (saveBtn) saveBtn.style.display = 'none';
}

async function showVideoBar() {
  const bar = document.getElementById('videoBar');
  if (!bar) return;
  bar.style.display = 'flex';
  const select = document.getElementById('videoModelSelect');
  if (!select || select.options.length) return;
  try {
    const resp = await fetch('/api/settings');
    const config = await resp.json();
    const models = config.video_models || [];
    select.innerHTML = '';
    models.forEach(m => {
      const opt = document.createElement('option');
      opt.value = m;
      opt.textContent = m;
      select.appendChild(opt);
    });
    if (config.active_video_model) select.value = config.active_video_model;
  } catch (err) {
    const status = document.getElementById('videoStatus');
    if (status) status.textContent = `加载视频模型失败：${err.message}`;
  }
}

function setVideoStatus(text, isError = false) {
  const status = document.getElementById('videoStatus');
  if (!status) return;
  status.textContent = text || '';
  status.style.color = isError ? 'var(--accent-red-light)' : '';
}

window.generateVideoFromImage = async function() {
  if (!generatedImageState.src) {
    setVideoStatus('请先生成图片作为参考图', true);
    return;
  }
  const modelSelect = document.getElementById('videoModelSelect');
  const durationSelect = document.getElementById('videoDurationSelect');
  const genBtn = document.getElementById('videoGenerateBtn');
  if (generatedVideoState.timer) {
    clearInterval(generatedVideoState.timer);
    generatedVideoState.timer = null;
  }
  if (genBtn) genBtn.disabled = true;
  const duration = durationSelect ? parseInt(durationSelect.value, 10) : 5;

  // 由系统当前设定的 AI 根据参考图与上下文优化视频提示词（含运镜与美学），失败则回退默认提示词
  let videoPrompt = '';
  setVideoStatus('正在根据参考图与上下文优化视频提示词…');
  try {
    const promptResp = await fetch('/api/videos/prompt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        image_prompt: generatedImageState.prompt,
        character: generatedImageState.character,
        style: generatedImageState.style,
        duration
      })
    });
    const promptResult = await promptResp.json();
    if (promptResp.ok && promptResult.prompt) {
      videoPrompt = promptResult.prompt;
      const base = generatedImageState.prompt ? `${generatedImageState.prompt}\n\n` : '';
      setImagePromptText(`${base}【视频提示词（AI 优化）】\n${videoPrompt}`, true);
    }
  } catch (err) {
    // 优化失败不阻断生成，由后端使用默认视频提示词
  }

  setVideoStatus('正在提交视频生成任务…');
  try {
    const resp = await fetch('/api/videos/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        image: generatedImageState.src,
        prompt: videoPrompt,
        model: modelSelect ? modelSelect.value : '',
        duration
      })
    });
    const result = await resp.json();
    if (!resp.ok || result.error) throw new Error(result.error || `HTTP ${resp.status}`);
    generatedVideoState.jobId = result.job_id;
    setVideoStatus(`视频生成中（${result.model} · ${result.duration}s），通常需要 1-5 分钟…`);
    generatedVideoState.timer = setInterval(pollVideoStatus, 8000);
  } catch (err) {
    if (genBtn) genBtn.disabled = false;
    setVideoStatus(`视频生成失败：${err.message}`, true);
  }
};

async function pollVideoStatus() {
  if (!generatedVideoState.jobId) return;
  try {
    const resp = await fetch(`/api/videos/status/${generatedVideoState.jobId}`);
    const result = await resp.json();
    if (!resp.ok || result.error) throw new Error(result.error || `HTTP ${resp.status}`);
    if (result.status === 'running') return;
    clearInterval(generatedVideoState.timer);
    generatedVideoState.timer = null;
    const genBtn = document.getElementById('videoGenerateBtn');
    if (genBtn) genBtn.disabled = false;
    if (result.status === 'error') {
      setVideoStatus(result.error || '视频生成失败', true);
      return;
    }
    generatedVideoState.src = result.video;
    setVideoStatus(`视频已生成（${result.model} · ${result.duration}s）`);
    const toggleBtn = document.getElementById('videoToggleBtn');
    if (toggleBtn) toggleBtn.style.display = '';
    const saveBtn = document.getElementById('videoSaveBtn');
    if (saveBtn) saveBtn.style.display = '';
    showGeneratedVideo(true);
  } catch (err) {
    clearInterval(generatedVideoState.timer);
    generatedVideoState.timer = null;
    const genBtn = document.getElementById('videoGenerateBtn');
    if (genBtn) genBtn.disabled = false;
    setVideoStatus(`视频生成失败：${err.message}`, true);
  }
}

function showGeneratedVideo(showVideo) {
  const img = document.getElementById('generatedImage');
  const video = document.getElementById('generatedVideo');
  const toggleBtn = document.getElementById('videoToggleBtn');
  if (!video || !generatedVideoState.src) return;
  generatedVideoState.showingVideo = showVideo;
  if (showVideo) {
    if (img) img.style.display = 'none';
    if (!video.src) video.src = generatedVideoState.src;
    video.style.display = 'block';
    video.play().catch(() => {});
    if (toggleBtn) toggleBtn.textContent = '看图片';
  } else {
    video.pause();
    video.style.display = 'none';
    if (img && generatedImageState.src) img.style.display = 'block';
    if (toggleBtn) toggleBtn.textContent = '看视频';
  }
}

window.toggleGeneratedVideo = function() {
  showGeneratedVideo(!generatedVideoState.showingVideo);
};

window.saveGeneratedVideo = function() {
  if (!generatedVideoState.src) return;
  const a = document.createElement('a');
  a.href = generatedVideoState.src;
  a.download = `${generatedImageState.character || '红楼梦'}-AI视频.mp4`;
  a.click();
};

window.generateImageForCharacter = async function(character) {
  openImageViewerLoading(`${character} · 人物画像`, '正在根据人物资料与小说事件生成画像…');
  try {
    const resp = await fetch('/api/images/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ character })
    });
    const result = await resp.json();
    if (!resp.ok || result.error) throw new Error(result.error || `HTTP ${resp.status}`);
    window.showGeneratedImage({ ...result, character, title: `${character} · 人物画像` });
  } catch (err) {
    const loading = document.getElementById('imageLoading');
    if (loading) {
      loading.style.display = 'block';
      loading.innerHTML = `<span style="color:var(--accent-red-light)">绘图失败：${imageEscHtml(err.message)}</span>`;
    }
  }
};

window.generateImageForConversation = async function() {
  if (typeof currentSessionId === 'undefined' || !currentSessionId) {
    alert('当前没有可用会话，先完成一轮对话后再生成图像');
    return;
  }
  openImageViewerLoading('当前对话 · 场景图像', '正在根据当前聊天内容生成叙事场景…');
  try {
    setImagePromptText('正在根据最近 AI 回复生成绘图提示词…', true);
    const requestBody = {
      session_id: currentSessionId,
      protagonist: typeof selectedProtagonist !== 'undefined' ? selectedProtagonist : null
    };
    const promptResp = await fetch('/api/images/conversation/prompt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody)
    });
    const promptResult = await promptResp.json();
    if (!promptResp.ok || promptResult.error) {
      throw new Error(promptResult.error || `HTTP ${promptResp.status}`);
    }
    setImagePromptText(promptResult.prompt, true);
    const meta = document.getElementById('imageModalMeta');
    if (meta) {
      meta.textContent = `${promptResult.model} · ${imageStyleLabel(promptResult.style)} · 提示词已生成，正在绘图`;
    }

    const resp = await fetch('/api/images/conversation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...requestBody,
        prompt: promptResult.prompt,
        model: promptResult.model,
        style: promptResult.style
      })
    });
    const result = await resp.json();
    if (!resp.ok || result.error) throw new Error(result.error || `HTTP ${resp.status}`);
    window.showGeneratedImage({
      ...result,
      character: '当前对话',
      title: '当前对话 · 场景图像'
    });
  } catch (err) {
    const loading = document.getElementById('imageLoading');
    if (loading) {
      loading.style.display = 'block';
      loading.innerHTML = `<span style="color:var(--accent-red-light)">绘图失败：${imageEscHtml(err.message)}</span>`;
    }
  }
};

function closeImageViewer() {
  const overlay = document.getElementById('imageOverlay');
  if (overlay) overlay.classList.remove('open');
}

function handleImageOverlayClick(e) {
  if (e.target === document.getElementById('imageOverlay')) closeImageViewer();
}

function saveGeneratedImage() {
  if (!generatedImageState.src) return;
  const a = document.createElement('a');
  a.href = generatedImageState.src;
  a.download = `${generatedImageState.character || '红楼梦'}-AI绘图.png`;
  a.click();
}

async function copyGeneratedImage() {
  const meta = document.getElementById('imageModalMeta');
  if (!generatedImageState.src) return;
  try {
    const resp = await fetch(generatedImageState.src);
    const blob = await resp.blob();
    await navigator.clipboard.write([
      new ClipboardItem({ [blob.type || 'image/png']: blob })
    ]);
    if (meta) meta.textContent = `${generatedImageState.model} · ${imageStyleLabel(generatedImageState.style)} · 已复制`;
  } catch (err) {
    if (meta) meta.textContent = `${generatedImageState.model} · 复制失败：${err.message}`;
  }
}

function bindImageViewerPan() {
  const stage = document.getElementById('imageStage');
  if (!stage || stage.dataset.bound) return;
  stage.dataset.bound = '1';

  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoomGeneratedImage(e.deltaY > 0 ? 0.9 : 1.1);
  }, { passive: false });

  stage.addEventListener('mousedown', (e) => {
    if (!generatedImageState.src) return;
    generatedImageState.dragging = true;
    generatedImageState.startX = e.clientX;
    generatedImageState.startY = e.clientY;
    generatedImageState.baseX = generatedImageState.x;
    generatedImageState.baseY = generatedImageState.y;
    stage.classList.add('dragging');
  });

  window.addEventListener('mousemove', (e) => {
    if (!generatedImageState.dragging) return;
    generatedImageState.x = generatedImageState.baseX + e.clientX - generatedImageState.startX;
    generatedImageState.y = generatedImageState.baseY + e.clientY - generatedImageState.startY;
    applyGeneratedImageTransform();
  });

  window.addEventListener('mouseup', () => {
    generatedImageState.dragging = false;
    stage.classList.remove('dragging');
  });
}

window.addEventListener('load', bindImageViewerPan);
