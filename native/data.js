const fs = require('fs');
const path = require('path');
const paths = require('./paths');

let dataDir;

function init() {
  dataDir = paths.content('app', 'data');
}

function load(name) {
  return JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8'));
}

module.exports = { init, load };
