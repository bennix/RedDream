const path = require('path');

let contentRoot = '';
let dataRoot = '';

function init(content, data) {
  contentRoot = content;
  dataRoot = data || content;
}

function content(...parts) {
  return path.join(contentRoot, ...parts);
}

function data(...parts) {
  return path.join(dataRoot, ...parts);
}

module.exports = { init, content, data };
