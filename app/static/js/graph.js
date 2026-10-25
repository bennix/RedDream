// ── 红楼梦人物关系图谱 ─────────────────────────────────────
// 优化：默认只显示核心人物（importance >= 75 的约20人）
// 其他人物通过筛选按钮动态加载，避免"毛线球"效果

let graphData = { nodes: [], links: [] };
let timelineData = [];
let currentChapter = Number(localStorage.getItem('hlm-current-chapter')) || null;
let protagonistAssets = new Map();
let simulation, g, linkSel, nodeSel, avatarSel, labelSel;
let currentFilter = 'core';
let svgSel, zoomBehavior;
let graphW = 0, graphH = 0;
let nodeById = new Map();
let searchBound = false;

const COLOR = {
  '爱情': '#c0392b', '恋人': '#c0392b',
  '婚姻': '#e74c3c', '夫妻': '#e74c3c',
  '亲情': '#d4a017', '祖孙': '#d4a017', '父子': '#d4a017',
  '母子': '#d4a017', '兄妹': '#d4a017', '孙媳': '#d4a017', '亲戚': '#d4a017',
  '友情': '#27ae60', '友人': '#27ae60', '表兄妹': '#2ecc71',
  '情谊': '#7f8c8d', '主仆': '#7f8c8d',
  '情敌': '#8e44ad', '竞争': '#8e44ad',
  '_default': '#5a3010'
};

function linkColor(d) {
  return COLOR[d.subtype] || COLOR[d.type] || COLOR._default;
}

// ── 初始化 ──────────────────────────────────────────────────
async function initGraph() {
  await Promise.all([loadTimeline(), loadProtagonistAssets()]);
  await loadGraphData();
  draw(currentFilter);

  if (!searchBound) {
    const input = document.getElementById('graphSearchInput');
    if (input) {
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          searchAndFocus();
        }
      });
      searchBound = true;
    }
  }
}

async function loadGraphData() {
  const q = currentChapter ? `?chapter=${encodeURIComponent(currentChapter)}` : '';
  const resp = await fetch(`/api/graph/data${q}`);
  graphData = await resp.json();
  if (graphData.timeline) applyChapterTheme(graphData.timeline);
}

async function loadTimeline() {
  const resp = await fetch('/api/graph/timeline');
  const data = await resp.json();
  timelineData = data.chapters || [];
  if (!currentChapter && timelineData.length) {
    currentChapter = timelineData[0].chapter;
  } else if (timelineData.length) {
    const min = data.min_chapter || timelineData[0].chapter;
    const max = data.max_chapter || timelineData[timelineData.length - 1].chapter;
    currentChapter = Math.max(min, Math.min(max, currentChapter));
  }
  renderTimelineControls(data);
}

async function loadProtagonistAssets() {
  const resp = await fetch('/api/graph/protagonists');
  const data = await resp.json();
  protagonistAssets = new Map((data.protagonists || []).map(p => [p.name, p.asset]));
}

function renderTimelineControls(data) {
  const slider = document.getElementById('chapterSlider');
  if (!slider || !timelineData.length) return;
  slider.min = data.min_chapter || timelineData[0].chapter;
  slider.max = data.max_chapter || timelineData[timelineData.length - 1].chapter;
  slider.value = currentChapter || slider.min;
  const current = nearestTimeline(currentChapter);
  updateTimelineText(current);
}

function nearestTimeline(chapter) {
  if (!timelineData.length) return null;
  const c = Number(chapter);
  let current = timelineData[0];
  timelineData.forEach(item => {
    if (Number(item.chapter) <= c) current = item;
  });
  return current;
}

function updateTimelineText(item) {
  if (!item) return;
  const label = document.getElementById('chapterLabel');
  const tone = document.getElementById('chapterTone');
  const summary = document.getElementById('chapterSummary');
  if (label) label.textContent = `第 ${currentChapter || item.chapter} 回`;
  if (tone) tone.textContent = `${item.event} · ${item.theme.name}`;
  if (summary) summary.textContent = item.summary;
}

function applyChapterTheme(item) {
  if (!item || !item.theme) return;
  const root = document.documentElement;
  root.style.setProperty('--chapter-bg', item.theme.background || 'var(--bg-primary)');
  root.style.setProperty('--chapter-accent', item.theme.accent || 'var(--accent-gold)');
  root.style.setProperty('--chapter-text', item.theme.text || 'var(--text-main)');
  root.style.setProperty('--chapter-overlay', item.theme.overlay || 'rgba(0,0,0,.62)');
  root.style.setProperty('--chapter-image', `url("${item.theme.asset}")`);
  updateTimelineText(item);
}

async function handleChapterSlide(value) {
  currentChapter = Number(value);
  localStorage.setItem('hlm-current-chapter', String(currentChapter));
  const current = nearestTimeline(currentChapter);
  applyChapterTheme(current);
  await loadGraphData();
  draw(currentFilter);
}

// ── 主绘制函数 ───────────────────────────────────────────────
function draw(filter) {
  currentFilter = filter;

  // 1. 根据 filter 决定显示哪些节点
  let visibleNodes, visibleNodeIds;

  if (filter === 'core') {
    // 默认：只显示 importance >= 75 的核心人物（约20人）
    visibleNodes = graphData.nodes.filter(n => n.importance >= 75);
  } else if (filter === 'all') {
    visibleNodes = graphData.nodes;
  } else if (filter === '爱情') {
    // 显示涉及爱情/婚姻关系的人物
    const relatedIds = new Set();
    graphData.links.forEach(l => {
      if (l.type === '恋人' || l.type === '夫妻' || l.subtype === '爱情' || l.subtype === '婚姻' || l.subtype === '情敌') {
        relatedIds.add(typeof l.source === 'object' ? l.source.id : l.source);
        relatedIds.add(typeof l.target === 'object' ? l.target.id : l.target);
      }
    });
    visibleNodes = graphData.nodes.filter(n => relatedIds.has(n.id));
  } else if (filter === '亲情') {
    const relatedIds = new Set();
    graphData.links.forEach(l => {
      if (l.subtype === '亲情' || ['祖孙','父子','母子','兄妹','孙媳','亲戚'].includes(l.subtype)) {
        relatedIds.add(typeof l.source === 'object' ? l.source.id : l.source);
        relatedIds.add(typeof l.target === 'object' ? l.target.id : l.target);
      }
    });
    visibleNodes = graphData.nodes.filter(n => relatedIds.has(n.id));
  } else {
    // 按家族筛选
    visibleNodes = graphData.nodes.filter(n => n.family && n.family.includes(filter));
  }

  visibleNodeIds = new Set(visibleNodes.map(n => n.id));

  // 2. 只保留两端都在可见集合内的关系
  const visibleLinks = graphData.links.filter(l => {
    const s = typeof l.source === 'object' ? l.source.id : l.source;
    const t = typeof l.target === 'object' ? l.target.id : l.target;
    return visibleNodeIds.has(s) && visibleNodeIds.has(t);
  });

  renderD3(visibleNodes, visibleLinks, filter);
}

// ── D3 渲染 ─────────────────────────────────────────────────
function renderD3(nodes, links, filter) {
  const svgEl = document.getElementById('graph-svg');
  const W = svgEl.clientWidth || 360;
  const H = svgEl.clientHeight || 500;
  graphW = W;
  graphH = H;

  // 深拷贝，避免 D3 污染原数据
  const nodesCopy = nodes.map(n => ({ ...n }));
  const linksCopy = links.map(l => ({
    ...l,
    source: typeof l.source === 'object' ? l.source.id : l.source,
    target: typeof l.target === 'object' ? l.target.id : l.target,
  }));

  d3.select('#graph-svg').selectAll('*').remove();

  const svg = d3.select('#graph-svg').attr('width', W).attr('height', H);
  svgSel = svg;
  g = svg.append('g');

  // 缩放
  const zoom = d3.zoom().scaleExtent([0.3, 4]).on('zoom', e => g.attr('transform', e.transform));
  zoomBehavior = zoom;
  svg.call(zoom);

  // 箭头标记
  const defs = svg.append('defs');
  const markerColors = [...new Set(Object.values(COLOR))];
  markerColors.forEach(color => {
    const id = 'arr-' + color.replace('#', '');
    defs.append('marker')
      .attr('id', id)
      .attr('viewBox', '0 -4 8 8')
      .attr('refX', 18).attr('refY', 0)
      .attr('markerWidth', 5).attr('markerHeight', 5)
      .attr('orient', 'auto')
      .append('path')
      .attr('d', 'M0,-4L8,0L0,4')
      .attr('fill', color);
  });

  const isAll = filter === 'all';
  const nCount = nodesCopy.length;
  const chargeStrength = isAll ? Math.max(-80, -8000 / Math.max(1, nCount)) : -180;

  nodeById = new Map(nodesCopy.map(n => [n.id, n]));

  // 力模拟
  simulation = d3.forceSimulation(nodesCopy)
    .force('link', d3.forceLink(linksCopy).id(d => d.id)
      .distance(d => {
        const base = isAll ? 60 : 100;
        return Math.max(20, base - (d.strength || 0) * 4);
      })
      .strength(isAll ? 0.25 : 0.4))
    .force('charge', d3.forceManyBody().strength(chargeStrength))
    .force('center', d3.forceCenter(W / 2, H / 2))
    .force('x', d3.forceX(W / 2).strength(isAll ? 0.08 : 0.02))
    .force('y', d3.forceY(H / 2).strength(isAll ? 0.08 : 0.02))
    .force('collision', d3.forceCollide().radius(d => nodeRadius(d) + (isAll ? 3 : 8)));

  // 关系线
  linkSel = g.append('g').attr('class', 'links').selectAll('line')
    .data(linksCopy).join('line')
    .attr('stroke', linkColor)
    .attr('stroke-width', d => Math.max(1, d.strength / 4))
    .attr('stroke-opacity', 0.65)
    .attr('marker-end', d => {
      const c = linkColor(d);
      return `url(#arr-${c.replace('#', '')})`;
    })
    .on('mouseover', showLinkTip)
    .on('mousemove', moveTip)
    .on('mouseout', hideTip);

  // 节点
  nodeSel = g.append('g').attr('class', 'nodes').selectAll('circle')
    .data(nodesCopy).join('circle')
    .attr('r', nodeRadius)
    .attr('fill', d => familyColor(d.family))
    .attr('stroke', '#d4a017')
    .attr('stroke-width', 1.5)
    .attr('cursor', 'pointer')
    .on('click', (e, d) => {
      if (window.openCharacterActionMenu) {
        window.openCharacterActionMenu(d.id, e.clientX, e.clientY);
      } else if (window.startChatWithCharacter) {
        window.startChatWithCharacter(d.id);
      }
    })
    .on('mouseover', showNodeTip)
    .on('mousemove', moveTip)
    .on('mouseout', hideTip)
    .call(
      d3.drag()
        .on('start', (e, d) => { if (!e.active) simulation.alphaTarget(0.3).restart(); d.fx = d.x; d.fy = d.y; })
        .on('drag', (e, d) => { d.fx = e.x; d.fy = e.y; })
        .on('end', (e, d) => { if (!e.active) simulation.alphaTarget(0); d.fx = null; d.fy = null; })
    );

  avatarSel = g.append('g').attr('class', 'node-avatars').selectAll('image')
    .data(nodesCopy.filter(d => protagonistAssets.has(d.id))).join('image')
    .attr('class', 'node-avatar-img')
    .attr('href', d => protagonistAssets.get(d.id))
    .attr('preserveAspectRatio', 'xMidYMid slice');

  // 标签
  labelSel = g.append('g').attr('class', 'labels').selectAll('text')
    .data(nodesCopy).join('text')
    .attr('class', 'node-label')
    .attr('text-anchor', 'middle')
    .attr('dy', d => -(nodeRadius(d) + 4))
    .style('display', d => (isAll && (d.importance || 0) < 75) ? 'none' : null)
    .text(d => d.id);

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  simulation.on('tick', () => {
    nodesCopy.forEach(d => {
      const r = nodeRadius(d);
      d.x = clamp(d.x, r, W - r);
      d.y = clamp(d.y, r, H - r);
    });
    linkSel
      .attr('x1', d => d.source.x).attr('y1', d => d.source.y)
      .attr('x2', d => d.target.x).attr('y2', d => d.target.y);
    nodeSel.attr('cx', d => d.x).attr('cy', d => d.y);
    avatarSel
      .attr('x', d => d.x - nodeRadius(d) * 0.75)
      .attr('y', d => d.y - nodeRadius(d) * 0.75)
      .attr('width', d => nodeRadius(d) * 1.5)
      .attr('height', d => nodeRadius(d) * 1.5);
    labelSel.attr('x', d => d.x).attr('y', d => d.y);
  });
}

function searchAndFocus() {
  const input = document.getElementById('graphSearchInput');
  if (!input) return;
  const name = (input.value || '').trim();
  if (!name) return;
  focusCharacter(name);
}

function focusCharacter(name) {
  const d = nodeById.get(name);
  if (!d || !svgSel || !zoomBehavior) {
    alert(`未找到人物：${name}`);
    return;
  }

  highlightCharacter(name);

  const scale = currentFilter === 'all' ? 1.9 : 2.3;
  const x = d.x ?? graphW / 2;
  const y = d.y ?? graphH / 2;
  const transform = d3.zoomIdentity
    .translate(graphW / 2 - x * scale, graphH / 2 - y * scale)
    .scale(scale);

  svgSel.transition().duration(450).call(zoomBehavior.transform, transform);
}

// ── 工具函数 ─────────────────────────────────────────────────
function nodeRadius(d) {
  const imp = d.importance || 50;
  if (currentFilter === 'all') {
    return Math.max(3, Math.sqrt(imp) * 0.55);
  }
  return Math.max(7, Math.sqrt(imp) * 1.1);
}

function familyColor(family) {
  if (!family) return '#5a3010';
  if (family.includes('贾府')) return '#8b1a1a';
  if (family.includes('林府')) return '#1a4a2a';
  if (family.includes('薛府')) return '#1a3a5a';
  if (family.includes('史府')) return '#4a2a5a';
  return '#5a3010';
}

// ── 筛选器 ──────────────────────────────────────────────────
function filterGraph(filter, btn) {
  document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  draw(filter);
}

// ── 高亮（对话中提及人物时调用）────────────────────────────
function highlightCharacter(name) {
  if (!nodeSel) return;
  nodeSel.each(function(d) {
    if (d.id === name) {
      d3.select(this).classed('node-highlight', true);
      setTimeout(() => d3.select(this).classed('node-highlight', false), 3500);
    }
  });
}

// ── Tooltip ──────────────────────────────────────────────────
function showNodeTip(event, d) {
  const tip = document.getElementById('graph-tooltip');
  tip.innerHTML = `<strong>${d.id}</strong><br>${d.family} · ${d.role}<br>
    <em style="color:#a08060;font-size:11px">${d.fate || ''}</em>
    <br><span style="color:#5a7a5a;font-size:10px">点击选择分析或对话</span>`;
  tip.style.display = 'block';
  tip.style.left = (event.clientX + 14) + 'px';
  tip.style.top = (event.clientY - 12) + 'px';
}

function showLinkTip(event, d) {
  const s = typeof d.source === 'object' ? d.source.id : d.source;
  const t = typeof d.target === 'object' ? d.target.id : d.target;
  const tip = document.getElementById('graph-tooltip');
  tip.innerHTML = `<strong>${s} → ${t}</strong><br>
    ${d.type}（${d.subtype || ''}）<br>
    <em style="color:#a08060;font-size:11px">${d.description || ''}</em>`;
  tip.style.display = 'block';
  tip.style.left = (event.clientX + 14) + 'px';
  tip.style.top = (event.clientY - 12) + 'px';
}

function moveTip(event) {
  const tip = document.getElementById('graph-tooltip');
  tip.style.left = (event.clientX + 14) + 'px';
  tip.style.top = (event.clientY - 12) + 'px';
}

function hideTip() {
  document.getElementById('graph-tooltip').style.display = 'none';
}

// ── 启动 ────────────────────────────────────────────────────
window.addEventListener('load', initGraph);
window.addEventListener('resize', () => draw(currentFilter));
