const fs = require('fs');
const path = require('path');
const paths = require('./paths');
const http = require('./http');

const REPO = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
const MIRRORS = [
  { id: 'hf-mirror', label: 'hf-mirror.com', base: 'https://hf-mirror.com' },
  { id: 'huggingface', label: 'huggingface.co', base: 'https://huggingface.co' },
];
const FILES = [
  { rel: 'config.json', size: 673 },
  { rel: 'tokenizer_config.json', size: 496 },
  { rel: 'special_tokens_map.json', size: 280 },
  { rel: 'tokenizer.json', size: 17082913 },
  { rel: 'onnx/model_quantized.onnx', size: 118308126 },
];

let job;

function modelDir() {
  const bundled = paths.content('models', REPO);
  if (readyDir(bundled)) return bundled;
  return paths.data('models', REPO);
}

function readyDir(dir) {
  return FILES.every((item) => {
    const file = path.join(dir, item.rel);
    return fs.existsSync(file) && fs.statSync(file).size === item.size;
  });
}

function filePath(rel) {
  return path.join(modelDir(), rel);
}

function fileSize(rel) {
  const file = filePath(rel);
  return fs.existsSync(file) ? fs.statSync(file).size : 0;
}

function ready() {
  return FILES.every((item) => fileSize(item.rel) === item.size);
}

function pytorchPresent() {
  return fs.existsSync(paths.content('models', 'paraphrase-multilingual-MiniLM-L12-v2', 'model.safetensors'));
}

function init() {}

function status() {
  const onnx = FILES[FILES.length - 1];
  const loaded = FILES.reduce((sum, item) => sum + Math.min(fileSize(item.rel), item.size), 0);
  const total = FILES.reduce((sum, item) => sum + item.size, 0);
  let state = 'missing';
  let message = '本地文档向量已在，不用再下载。查询权重还没有：量化 ONNX 约 113MB，词表约 16MB。优先从 hf-mirror.com 下载，失败再试 huggingface.co。目录里已有的 PyTorch safetensors（463MB）不能被桌面版直接加载。';
  if (ready()) {
    state = 'ready';
    message = '查询使用 Transformers.js 量化 ONNX（hf-mirror，113MB）。文档向量用同一套权重在本地计算，和查询是同一个空间。PyTorch safetensors 与原来的 Chroma 文件仍保留，不参与检索。';
  } else if (job) {
    state = job.error ? 'error' : 'downloading';
    message = job.message;
  } else if (loaded > 0) {
    state = 'partial';
    message = `查询权重不完整（${mb(loaded)} / ${mb(total)}）。可在设置里重新从镜像下载。`;
  }
  return {
    state,
    message,
    loaded,
    total,
    mirror: MIRRORS[0].label,
    fallback: MIRRORS[1].label,
    pytorch_present: pytorchPresent(),
    onnx_ready: ready(),
  };
}

function mb(bytes) {
  return `${(bytes / 1048576).toFixed(1)}MB`;
}

function startDownload() {
  if (ready()) return status();
  if (!job || job.error) {
    job = { message: '正在连接 hf-mirror.com …', error: null };
    download().catch((err) => {
      job.error = err;
      job.message = `权重下载失败：${err.message || err}`;
    });
  }
  return status();
}

async function download() {
  fs.mkdirSync(path.join(modelDir(), 'onnx'), { recursive: true });
  let mirror = MIRRORS[0];
  for (const item of FILES) {
    if (fileSize(item.rel) === item.size) continue;
    const dest = filePath(item.rel);
    job.message = `正在从 ${mirror.label} 下载 ${item.rel} …`;
    try {
      await downloadFile(item, dest, mirror);
    } catch (err) {
      mirror = MIRRORS[1];
      job.message = `镜像失败，改从 ${mirror.label} 下载 ${item.rel} …`;
      await downloadFile(item, dest, mirror);
    }
    if (fileSize(item.rel) !== item.size) {
      throw new Error(`${item.rel} 大小不符`);
    }
  }
  job = null;
}

async function downloadFile(item, dest, mirror) {
  const url = `${mirror.base}/${REPO}/resolve/main/${item.rel}`;
  const resp = await http.request(url);
  if (!resp.ok) throw new Error(`${mirror.label} 返回 ${resp.status}`);
  const tmp = `${dest}.part`;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const file = fs.createWriteStream(tmp);
  const reader = resp.body.getReader();
  let received = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (!file.write(Buffer.from(value))) await new Promise((resolve) => file.once('drain', resolve));
      job.message = `正在从 ${mirror.label} 下载 ${item.rel}（${mb(received)} / ${mb(item.size)}）`;
    }
  } finally {
    await new Promise((resolve, reject) => {
      file.on('error', reject);
      file.end(resolve);
    });
  }
  fs.renameSync(tmp, dest);
}

module.exports = { init, ready, status, startDownload, modelDir };
