const db = require('./db');
const fernet = require('./fernet');
const weights = require('./weights');

const DEFAULT_MODELS = [
  'anthropic/claude-sonnet-4.6',
  'z-ai/glm-5v-turbo',
  'openai/gpt-5.4',
];
const DEFAULT_IMAGE_MODELS = [
  'openai/gpt-image-2',
  'google/gemini-3-pro-image-preview',
];
const DEFAULT_VIDEO_MODELS = ['google/veo-3.1-generate-001'];
const DEFAULT_EMBEDDING_MODELS = [
  'local/paraphrase-multilingual-MiniLM-L12-v2',
  'openai/text-embedding-3-large',
  'google/gemini-embedding-2',
];
const IMAGE_STYLES = [
  { id: 'gongbi', label: '工笔' },
  { id: 'realistic', label: '写实' },
  { id: 'guofeng', label: '国风' },
];

let key;

function init() {
  weights.init();
  key = fernet.loadKey(require('./paths').data('instance'));
}

function setEncrypted(name, value) {
  const encrypted = fernet.encrypt(value, key);
  const existing = db.get('SELECT id FROM settings WHERE key = ?', [name]);
  const now = new Date().toISOString();
  if (existing) db.run('UPDATE settings SET value = ?, updated_at = ? WHERE key = ?', [encrypted, now, name]);
  else db.run('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)', [name, encrypted, now]);
  db.persist();
}

function getEncrypted(name, fallback = null) {
  const row = db.get('SELECT value FROM settings WHERE key = ?', [name]);
  if (!row) return fallback;
  try { return fernet.decrypt(row.value, key); } catch (_) { return fallback; }
}

function setPlain(name, value) {
  const existing = db.get('SELECT id FROM settings WHERE key = ?', [name]);
  const now = new Date().toISOString();
  if (existing) db.run('UPDATE settings SET value = ?, updated_at = ? WHERE key = ?', [value, now, name]);
  else db.run('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)', [name, value, now]);
  db.persist();
}

function getPlain(name, fallback = null) {
  const row = db.get('SELECT value FROM settings WHERE key = ?', [name]);
  return row ? row.value : fallback;
}

function mask(value) {
  if (!value || value.length < 4) return '●●●●';
  return '●'.repeat(value.length - 4) + value.slice(-4);
}

function getAllConfig() {
  const apiKey = getEncrypted('api_key', '') || '';
  const models = JSON.parse(getPlain('models', '') || 'null') || DEFAULT_MODELS;
  const activeModel = getPlain('active_model', DEFAULT_MODELS[0]);
  let imageModels = JSON.parse(getPlain('image_models', '') || 'null') || DEFAULT_IMAGE_MODELS;
  let activeImageModel = getPlain('active_image_model', DEFAULT_IMAGE_MODELS[0]);
  let imageStyle = getPlain('image_style', IMAGE_STYLES[0].id);
  let videoModels = JSON.parse(getPlain('video_models', '') || 'null') || DEFAULT_VIDEO_MODELS;
  let activeVideoModel = getPlain('active_video_model', DEFAULT_VIDEO_MODELS[0]);
  let embeddingModels = JSON.parse(getPlain('embedding_models', '') || 'null') || DEFAULT_EMBEDDING_MODELS;
  let activeEmbeddingModel = getPlain('active_embedding_model', DEFAULT_EMBEDDING_MODELS[0]);
  if (activeImageModel && !imageModels.includes(activeImageModel) && imageModels.length) activeImageModel = imageModels[0];
  if (activeVideoModel && !videoModels.includes(activeVideoModel) && videoModels.length) activeVideoModel = videoModels[0];
  if (activeEmbeddingModel && !embeddingModels.includes(activeEmbeddingModel) && embeddingModels.length) {
    activeEmbeddingModel = embeddingModels[0];
  }
  if (!IMAGE_STYLES.some((s) => s.id === imageStyle)) imageStyle = IMAGE_STYLES[0].id;
  return {
    api_key_masked: apiKey ? mask(apiKey) : '',
    has_api_key: Boolean(apiKey),
    invite_url: 'https://zenmux.ai/invite/GBQMC5',
    invite_code: 'GBQMC5',
    models,
    active_model: activeModel,
    image_models: imageModels,
    active_image_model: activeImageModel,
    image_styles: IMAGE_STYLES,
    image_style: imageStyle,
    video_models: videoModels,
    active_video_model: activeVideoModel,
    embedding_models: embeddingModels,
    active_embedding_model: activeEmbeddingModel,
    embedding_status: weights.status(),
    base_url: 'https://zenmux.ai/api/v1',
  };
}

function save(data) {
  if (data.api_key && !String(data.api_key).includes('●')) setEncrypted('api_key', data.api_key);
  if (data.models) setPlain('models', JSON.stringify(data.models));
  if (data.active_model) setPlain('active_model', data.active_model);
  if (data.image_models) setPlain('image_models', JSON.stringify(data.image_models));
  if (data.active_image_model) setPlain('active_image_model', data.active_image_model);
  if (data.image_style) setPlain('image_style', data.image_style);
  if (data.video_models) setPlain('video_models', JSON.stringify(data.video_models));
  if (data.active_video_model) setPlain('active_video_model', data.active_video_model);
  if (data.embedding_models) setPlain('embedding_models', JSON.stringify(data.embedding_models));
  if (data.active_embedding_model) setPlain('active_embedding_model', data.active_embedding_model);
  return getAllConfig();
}

function activeEmbeddingModel() {
  const models = JSON.parse(getPlain('embedding_models', '') || 'null') || DEFAULT_EMBEDDING_MODELS;
  const active = getPlain('active_embedding_model', models[0]);
  return models.includes(active) ? active : models[0];
}

module.exports = {
  init, setEncrypted, getEncrypted, setPlain, getPlain, getAllConfig, save, activeEmbeddingModel, IMAGE_STYLES,
};
