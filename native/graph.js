const fs = require('fs');
const path = require('path');
const paths = require('./paths');
const data = require('./data');

let instanceDir;

const STRONG = ['家的', '姥姥', '嬷嬷'];
const MEDIUM = ['奶奶', '太太', '夫人', '太君', '小姐', '姑娘', '公子', '先生', '老爷', '大爷', '二爷', '三爷', '四爷', '五爷', '六爷'];
const GENERIC = ['婆子', '丫头', '媳妇', '嫂子'];
const TITLE_RE = new RegExp(`[\\u4e00-\\u9fff]{1,6}(?:${[...STRONG, ...MEDIUM, ...GENERIC].join('|')})`, 'g');
const DISALLOWED = ['那', '这', '一', '两', '几', '众', '诸', '各', '每', '此', '彼'];
const STOP = new Set(['众人', '丫头', '婆子', '老爷', '太太', '姑娘', '小姐', '公子', '先生', '夫人', '奶奶', '姥姥']);

function init() {
  instanceDir = paths.content('instance');
}

function readJson(file) {
  if (!fs.existsSync(file)) return null;
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; }
}

function extractCandidates(text) {
  if (!text) return new Set();
  const counts = new Map();
  for (const match of text.matchAll(TITLE_RE)) {
    const value = match[0];
    if (value.length >= 2) counts.set(value, (counts.get(value) || 0) + 1);
  }
  const out = new Set();
  for (const [name, count] of counts) {
    if (DISALLOWED.includes(name[0])) continue;
    let min = 10;
    if (STRONG.some((s) => name.endsWith(s))) min = 1;
    else if (MEDIUM.some((s) => name.endsWith(s))) min = 2;
    else if (GENERIC.some((s) => name.endsWith(s))) min = 4;
    if (count < min || STOP.has(name)) continue;
    out.add(name);
  }
  return out;
}

function allCharacterNames(characters, relations, events) {
  const names = new Set(Object.keys(characters));
  for (const rel of relations) {
    if (rel.source) names.add(rel.source);
    if (rel.target) names.add(rel.target);
  }
  for (const event of events) for (const name of event.characters || []) if (name) names.add(name);
  const derivedPath = path.join(instanceDir, 'derived_character_names_v2.json');
  const derived = readJson(derivedPath);
  if (Array.isArray(derived) && derived.length) {
    for (const name of derived) if (typeof name === 'string' && name.trim()) names.add(name);
  }
  const alias = new Map();
  for (const [canonical, info] of Object.entries(characters)) {
    for (const item of info.aliases || []) {
      if (item && !alias.has(item)) alias.set(item, canonical);
    }
  }
  return new Set([...names].map((name) => alias.get(name) || name));
}

function relationActive(relation, chapter) {
  if (chapter == null) return true;
  const chapters = relation.chapters || [];
  if (!chapters.length) return false;
  return chapters.some((item) => Number(item) <= chapter);
}

function namesVisible(characters, relations, events, chapter) {
  const names = new Set();
  for (const [name, info] of Object.entries(characters)) {
    if (Number(info.chapter_intro || 0) && Number(info.chapter_intro) <= chapter) names.add(name);
  }
  for (const relation of relations) {
    if (relationActive(relation, chapter)) {
      names.add(relation.source);
      names.add(relation.target);
    }
  }
  for (const event of events) {
    if (Number(event.chapter || 0) <= chapter) for (const name of event.characters || []) names.add(name);
  }
  names.delete(undefined);
  names.delete(null);
  names.delete('');
  return names;
}

function nearestTimeline(chapters, chapter) {
  if (!chapters.length || chapter == null) return null;
  const eligible = chapters.filter((item) => Number(item.chapter || 0) <= chapter);
  return eligible.length ? eligible[eligible.length - 1] : chapters[0];
}

function graphData(chapter) {
  const characters = data.load('characters.json');
  const relations = data.load('relations.json');
  const events = data.load('events.json');
  const chapters = data.load('chapters.json');
  const names = chapter != null
    ? namesVisible(characters, relations, events, chapter)
    : allCharacterNames(characters, relations, events);
  const nodes = [...names].map((name) => {
    const info = characters[name] || {};
    const importance = info.importance ?? 10;
    return {
      id: name,
      family: info.family || '未知',
      role: info.role || '角色',
      importance,
      fate: info.fate || '',
      core: importance >= 75,
      chapter_intro: info.chapter_intro || 0,
    };
  }).sort((a, b) => (Number(b.importance) - Number(a.importance)) || a.id.localeCompare(b.id, 'zh'));
  const visible = new Set(nodes.map((node) => node.id));
  const links = relations
    .filter((rel) => relationActive(rel, chapter))
    .map((rel) => ({
      source: rel.source,
      target: rel.target,
      type: rel.type,
      subtype: rel.subtype || '',
      strength: rel.strength,
      description: rel.description || '',
      chapters: rel.chapters || [],
    }))
    .filter((link) => visible.has(link.source) && visible.has(link.target));
  return { nodes, links, chapter, timeline: nearestTimeline(chapters, chapter) };
}

function timeline() {
  const chapters = data.load('chapters.json');
  const nums = chapters.map((item) => item.chapter);
  return { chapters, min_chapter: Math.min(...nums), max_chapter: Math.max(...nums) };
}

function protagonists() {
  const characters = data.load('characters.json');
  return data.load('protagonists.json').map((item) => {
    const info = characters[item.name] || {};
    return {
      ...item,
      family: info.family || '',
      role: info.role || '',
      personality: info.personality || '',
      fate: info.fate || '',
      importance: info.importance || 0,
    };
  });
}

function characterDetail(name) {
  const characters = data.load('characters.json');
  const relations = data.load('relations.json');
  const events = data.load('events.json');
  if (!allCharacterNames(characters, relations, events).has(name)) return null;
  const info = characters[name] || { family: '未知', role: '角色', importance: 10, fate: '' };
  return {
    name,
    info,
    relations: relations.filter((rel) => rel.source === name || rel.target === name),
    events: events.filter((event) => (event.characters || []).includes(name)),
  };
}

function eventDetail(id) {
  return data.load('events.json').find((event) => event.id === id) || null;
}

module.exports = { init, graphData, timeline, protagonists, characterDetail, eventDetail };
