#!/bin/bash
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [ ! -x node_modules/.bin/electron ]; then
  echo "正在安装 Electron…"
  npm install || exit 1
fi
exec npm start
