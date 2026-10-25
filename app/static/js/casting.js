// ── 选角评估（研究者身份）───────────────────────────────────
const CASTING_MAX_FILES = 5;
const CASTING_MAX_SIZE = 8 * 1024 * 1024;
let castingFiles = [];

function openCasting() {
  document.getElementById('castingOverlay').classList.add('open');
  setCastingHint('');
  renderCastingFileList();
}

function closeCasting() {
  document.getElementById('castingOverlay').classList.remove('open');
}

function handleCastingOverlayClick(e) {
  if (e.target === document.getElementById('castingOverlay')) closeCasting();
}

function setCastingHint(text, isError = false) {
  const hint = document.getElementById('castingHint');
  hint.textContent = text;
  hint.style.color = isError ? 'var(--accent-red-light)' : '';
}

function handleCastingFiles(fileList) {
  const files = [...fileList];
  document.getElementById('castingFileInput').value = '';
  for (const f of files) {
    if (castingFiles.length >= CASTING_MAX_FILES) {
      setCastingHint(`最多上传 ${CASTING_MAX_FILES} 个附件`, true);
      break;
    }
    if (f.size > CASTING_MAX_SIZE) {
      setCastingHint(`「${f.name}」超过 8MB，已跳过`, true);
      continue;
    }
    castingFiles.push(f);
  }
  renderCastingFileList();
}

function removeCastingFile(index) {
  castingFiles.splice(index, 1);
  setCastingHint('');
  renderCastingFileList();
}

function castingFileKind(f) {
  if (f.type.startsWith('image/')) return '照片';
  if (/\.pdf$/i.test(f.name)) return 'PDF';
  return '文本';
}

function renderCastingFileList() {
  const list = document.getElementById('castingFileList');
  if (!castingFiles.length) {
    list.innerHTML = '<div class="casting-file-empty">尚未添加附件（也可只填写说明）</div>';
    return;
  }
  list.innerHTML = castingFiles.map((f, i) => `
    <div class="casting-file-item">
      <span class="casting-file-kind">${castingFileKind(f)}</span>
      <span class="casting-file-name" title="${escHtml(f.name)}">${escHtml(f.name)}</span>
      <span class="casting-file-size">${(f.size / 1024).toFixed(0)} KB</span>
      <button type="button" onclick="removeCastingFile(${i})">×</button>
    </div>`).join('');
}

function castingSummaryText(candidateName, notes) {
  const lines = ['【选角评估】'];
  if (candidateName) lines.push(`候选人：${candidateName}`);
  const materials = castingFiles.map(f => `${f.name}（${castingFileKind(f)}）`);
  lines.push('提交材料：' + (materials.length ? materials.join('、') : '无附件'));
  if (notes) lines.push(`补充说明：${notes}`);
  return lines.join('\n');
}

async function submitCasting() {
  if (isStreaming) return;
  const candidateName = document.getElementById('candidateNameInput').value.trim();
  const notes = document.getElementById('castingNotesInput').value.trim();
  if (!castingFiles.length && !notes) {
    setCastingHint('请至少上传一份材料或填写说明', true);
    return;
  }

  if (!currentSessionId) await newSession();

  const form = new FormData();
  form.append('session_id', currentSessionId);
  form.append('candidate_name', candidateName);
  form.append('notes', notes);
  castingFiles.forEach(f => form.append('files', f));

  closeCasting();
  isStreaming = true;
  document.getElementById('sendBtn').disabled = true;
  const imageBtn = document.getElementById('conversationImageBtn');
  if (imageBtn) imageBtn.disabled = true;

  appendMessage('user', castingSummaryText(candidateName, notes));
  const bubble = appendMessage('assistant', '');
  bubble.innerHTML = '<span style="color:var(--text-muted);font-size:12px">研究者正在评估候选人材料…</span>';

  try {
    const resp = await fetch('/api/casting/evaluate', { method: 'POST', body: form });
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(err.error || `HTTP ${resp.status}`);
    }

    const reader = resp.body.getReader();
    const dec = new TextDecoder();
    let full = '';
    bubble.innerHTML = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = dec.decode(value).split('\n').filter(l => l.startsWith('data: '));
      for (const line of lines) {
        try {
          const d = JSON.parse(line.slice(6));
          if (d.error) {
            bubble.innerHTML = `<span style="color:var(--accent-red-light)">${escHtml(d.error)}</span>`;
            break;
          }
          if (d.content) {
            full += d.content;
            bubble.textContent = full;
            document.getElementById('chatMessages').scrollTop = 999999;
          }
          if (d.done) {
            bubble.innerHTML = renderMarkdown(full);
            await runMermaidIn(bubble);
            document.getElementById('chatMessages').scrollTop = 999999;
            loadSessions();
          }
        } catch (_) {}
      }
    }

    // 评估完成后清空表单，便于评估下一位候选人
    castingFiles = [];
    document.getElementById('candidateNameInput').value = '';
    document.getElementById('castingNotesInput').value = '';
  } catch (err) {
    bubble.innerHTML = `<span style="color:var(--accent-red-light)">评估失败：${escHtml(err.message)}</span>`;
  }

  isStreaming = false;
  document.getElementById('sendBtn').disabled = false;
  if (imageBtn) imageBtn.disabled = false;
}
