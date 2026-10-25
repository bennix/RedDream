const fs = require('fs');
const path = require('path');
const paths = require('./paths');
const source = require('./source');

let templateDir;
const VENDOR = [
  ['https://cdn.jsdelivr.net/npm/marked@12/marked.min.js', '/static/vendor/marked.min.js'],
  ['https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js', '/static/vendor/mermaid.min.js'],
  ['https://d3js.org/d3.v7.min.js', '/static/vendor/d3.min.js'],
];

function init() {
  templateDir = paths.content('app', 'templates');
}

function esc(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

function localize(html) {
  let out = html.replace(/\{\{\s*url_for\('static',\s*filename='([^']+)'\)\s*\}\}/g, '/static/$1');
  for (const [from, to] of VENDOR) out = out.split(from).join(to);
  return out;
}

function indexPage() {
  const index = fs.readFileSync(path.join(templateDir, 'index.html'), 'utf8');
  const base = fs.readFileSync(path.join(templateDir, 'base.html'), 'utf8');
  const block = index.match(/\{% block body %\}([\s\S]*)\{% endblock %\}/);
  return localize(base.replace('{% block body %}{% endblock %}', block ? block[1] : ''));
}

function sourcePage(chapter, embedded) {
  const item = source.getChapter(chapter);
  if (!item) return null;
  const paras = item.text.split('\n').filter((line) => line.trim()).map((line) => `<p>${esc(line)}</p>`).join('\n');
  const back = embedded ? '' : '<a class="source-back" href="/">← 返回分析系统</a>';
  const body = `<main class="source-page"><article class="source-reader">${back}<h1>${esc(item.title)}</h1><div class="source-meta">第 ${item.chapter} 回原文</div><div class="source-text">${paras}</div></article></main>`;
  const base = fs.readFileSync(path.join(templateDir, 'base.html'), 'utf8');
  return localize(base.replace('{% block body %}{% endblock %}', body));
}

module.exports = { init, indexPage, sourcePage };
