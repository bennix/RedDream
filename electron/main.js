const path = require('path');
const { app, BrowserWindow, Menu, dialog, protocol, shell } = require('electron');
const native = require('../native');

const DEV_ROOT = path.join(__dirname, '..');

function contentRoot() {
  return app.isPackaged ? process.resourcesPath : DEV_ROOT;
}

function dataRoot() {
  return app.isPackaged ? app.getPath('userData') : DEV_ROOT;
}

function iconPath() {
  return path.join(contentRoot(), 'app', 'static', 'assets', 'characters', 'jia-baoyu.png');
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

let mainWindow = null;

function buildMenu() {
  const template = [
    {
      label: '红楼梦',
      submenu: [
        { role: 'about', label: '关于红楼梦' },
        { type: 'separator' },
        { role: 'hide', label: '隐藏' },
        { role: 'hideOthers', label: '隐藏其他' },
        { role: 'unhide', label: '显示全部' },
        { type: 'separator' },
        { role: 'quit', label: '退出' },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新加载' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' },
      ],
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'zoom', label: '缩放' },
        { role: 'close', label: '关闭' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function attachGuards(win) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('app://')) return { action: 'allow' };
    shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('app://')) return;
    event.preventDefault();
    if (url.startsWith('http://') || url.startsWith('https://')) shell.openExternal(url);
  });
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 720,
    backgroundColor: '#1a0a00',
    title: '红楼梦',
    icon: iconPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  attachGuards(mainWindow);
  if (process.env.REDDREAM_SMOKE === '1') {
    mainWindow.webContents.on('did-finish-load', async () => {
      try {
        const result = await mainWindow.webContents.executeJavaScript(`(async () => {
          const timeline = await fetch('/api/graph/timeline').then((r) => r.json());
          const created = await fetch('/api/sessions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: '原生自检' })
          }).then((r) => r.json());
          await fetch('/api/sessions/batch-delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: [created.id] })
          });
          return {
            title: document.title,
            logo: document.querySelector('.logo')?.textContent || '',
            chapters: (timeline.chapters || []).length,
            session: created.id || 0,
            graph: !!document.getElementById('graph-svg'),
            input: !!document.getElementById('chatInput')
          };
        })()`);
        console.log(`SMOKE ${JSON.stringify(result)}`);
      } catch (err) {
        console.log(`SMOKE_FAIL ${err.message || err}`);
      }
      app.quit();
    });
  }
  await mainWindow.loadURL('app://local/');
}

app.setName('红楼梦');
app.setAboutPanelOptions({
  applicationName: '红楼梦',
  applicationVersion: '1.0.0',
  version: '原生桌面版',
  copyright: '复旦大学曦源项目 2026',
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    if (process.platform === 'darwin' && app.dock) app.dock.setIcon(iconPath());
    buildMenu();
    protocol.handle('app', async (request) => {
      const result = await native.fromRequest(request);
      return native.toResponse(result);
    });
    try {
      await native.init(contentRoot(), dataRoot());
      await createWindow();
    } catch (err) {
      dialog.showErrorBox('红楼梦无法启动', String(err && err.message ? err.message : err));
      app.quit();
    }
  });

  app.on('window-all-closed', () => app.quit());
}
