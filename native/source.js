const fs = require('fs');
const path = require('path');
const paths = require('./paths');

const CN_NUM = { '零': 0, '〇': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
let novelPath;
let cache;

function init() {
  novelPath = paths.content('instance', 'novel_120.md');
  cache = null;
}

function chapterToInt(value) {
  if (value == null) return null;
  let raw = String(value).trim();
  if (!raw) return null;
  if (/^\d+$/.test(raw)) return Number(raw);
  raw = raw.replaceAll('第', '').replaceAll('回', '');
  if (raw === '百二十' || raw === '一百二十') return 120;
  let total = 0;
  if (raw.includes('百')) {
    const [left, rest] = raw.split('百');
    total += (left ? (CN_NUM[left] ?? 1) : 1) * 100;
    raw = rest;
  }
  if (raw.includes('十')) {
    const [left, right] = raw.split('十');
    total += (left ? (CN_NUM[left] ?? 1) : 1) * 10;
    if (right) total += CN_NUM[right] || 0;
  } else if (raw) total += CN_NUM[raw] || 0;
  return total || null;
}

function chapters() {
  if (cache) return cache;
  cache = new Map();
  if (!fs.existsSync(novelPath)) return cache;
  const text = fs.readFileSync(novelPath, 'utf8');
  const pattern = /(?:^|\n)#{1,3}\s*(第[零一二三四五六七八九十百廿卅两〇0-9]+回[^\n]*)/g;
  const matches = [...text.matchAll(pattern)];
  matches.forEach((match, idx) => {
    const title = match[1].trim();
    const start = match.index + match[0].length;
    const end = idx + 1 < matches.length ? matches[idx + 1].index : text.length;
    const num = title.match(/第([^回]+)回/);
    const chapter = chapterToInt(num ? num[1] : idx + 1);
    if (!chapter) return;
    let body = text.slice(start, end).trim().replace(/\n-{2,}\n/g, '\n');
    cache.set(chapter, { chapter, title, text: body });
  });
  return cache;
}

function getChapter(chapter) {
  return chapters().get(Number(chapter)) || null;
}

function sourceUrl(chapter) {
  const n = chapterToInt(chapter);
  return n ? `/source/novel/${n}` : '';
}

module.exports = { init, getChapter, sourceUrl, chapterToInt };
