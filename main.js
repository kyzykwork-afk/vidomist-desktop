'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, Menu, dialog, protocol, session } = require('electron');

const APP_TITLE = 'Калькулятор середнього балу';
const APP_ID = 'ua.apostolove.vidomist.calculator';
const SCHEME = 'app';
const HOST = 'vidomist';

// Keep Windows taskbar icon & grouping tied cleanly to this app
if (process.platform === 'win32') {
  app.setAppUserModelId(APP_ID);
}

// Optional USB/portable data mode: if `portable.txt` exists next to the executable,
// store user data in `./data/` alongside the app; otherwise use standard `%AppData%\VidomistCalculator`
function configureUserDataPath() {
  try {
    const exeDir = path.dirname(process.execPath);
    const portableFlag = path.join(exeDir, 'portable.txt');
    if (fs.existsSync(portableFlag)) {
      const portableDataDir = path.join(exeDir, 'data');
      fs.mkdirSync(portableDataDir, { recursive: true });
      app.setPath('userData', portableDataDir);
      return;
    }
  } catch {
    // Fall back to standard AppData directory
  }
  const standardDir = path.join(app.getPath('appData'), 'VidomistCalculator');
  app.setPath('userData', standardDir);
}

configureUserDataPath();

// Register secure custom protocol so localStorage, IndexedDB snapshots, and web APIs
// work 100% offline with zero open TCP ports (no Windows Firewall prompts).
protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

// Enforce single instance so double-clicking the shortcut focuses the open window
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow = null;

function getWindowStateFile() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function loadWindowState() {
  const defaults = { width: 1366, height: 840, isMaximized: true };
  try {
    const raw = fs.readFileSync(getWindowStateFile(), 'utf8');
    const parsed = JSON.parse(raw);
    return {
      width: typeof parsed.width === 'number' && parsed.width >= 800 ? parsed.width : defaults.width,
      height: typeof parsed.height === 'number' && parsed.height >= 560 ? parsed.height : defaults.height,
      x: typeof parsed.x === 'number' ? parsed.x : undefined,
      y: typeof parsed.y === 'number' ? parsed.y : undefined,
      isMaximized: Boolean(parsed.isMaximized),
    };
  } catch {
    return defaults;
  }
}

function saveWindowState(win) {
  if (!win || win.isDestroyed()) return;
  try {
    const isMaximized = win.isMaximized();
    const bounds = isMaximized ? win.getNormalBounds() : win.getBounds();
    fs.writeFileSync(
      getWindowStateFile(),
      JSON.stringify({ ...bounds, isMaximized }, null, 2),
      'utf8'
    );
  } catch {
    // Non-critical
  }
}

function loadLastSaveDir() {
  try {
    const file = path.join(app.getPath('userData'), 'last-save-dir.txt');
    const dir = fs.readFileSync(file, 'utf8').trim();
    if (dir && fs.existsSync(dir)) return dir;
  } catch {
    // Ignore
  }
  return app.getPath('documents');
}

function persistLastSaveDir(filePath) {
  try {
    const dir = path.dirname(filePath);
    if (dir) {
      fs.writeFileSync(path.join(app.getPath('userData'), 'last-save-dir.txt'), dir, 'utf8');
    }
  } catch {
    // Non-critical
  }
}

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const map = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
    '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2',
  };
  return map[ext] || 'application/octet-stream';
}

function registerAppProtocol() {
  const appDir = path.resolve(__dirname, 'app');

  protocol.handle(SCHEME, (request) => {
    try {
      const reqUrl = new URL(request.url);
      let relPath = decodeURIComponent(reqUrl.pathname || '/');
      if (relPath === '/' || relPath === '') {
        relPath = '/index.html';
      }
      const targetPath = path.resolve(appDir, '.' + relPath);
      if (!targetPath.startsWith(appDir + path.sep) && targetPath !== appDir) {
        return new Response('Forbidden', { status: 403 });
      }
      if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
        return new Response('Not Found', { status: 404 });
      }
      const data = fs.readFileSync(targetPath);
      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': getMimeType(targetPath),
          'Cache-Control': 'no-store',
        },
      });
    } catch {
      return new Response('Internal Error', { status: 500 });
    }
  });
}

function setupOfflineSecurity() {
  // Guarantee 100% offline execution: block any unintended external HTTP(S) traffic
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    const url = details.url || '';
    const allowed =
      url.startsWith(`${SCHEME}://`) ||
      url.startsWith('blob:') ||
      url.startsWith('data:') ||
      url.startsWith('devtools:');
    callback({ cancel: !allowed });
  });

  // Native Windows "Save As" dialog for Excel (.xlsx), Word (.doc), JSON, HTML, and PNG exports
  session.defaultSession.on('will-download', (_event, item) => {
    const suggestedName = item.getFilename() || 'report';
    const defaultDir = loadLastSaveDir();
    item.setSaveDialogOptions({
      title: 'Зберегти файл',
      defaultPath: path.join(defaultDir, suggestedName),
      buttonLabel: 'Зберегти',
    });
    item.once('done', (_e, state) => {
      if (state === 'completed') {
        const savedPath = item.getSavePath();
        if (savedPath) persistLastSaveDir(savedPath);
      }
    });
  });
}

function setupUkrainianMenu() {
  const template = [
    {
      label: 'Файл',
      submenu: [
        {
          label: 'Друк / Зберегти PDF',
          accelerator: 'CmdOrCtrl+P',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.print({ silent: false, printBackground: true });
            }
          },
        },
        { type: 'separator' },
        { label: 'Вихід', accelerator: 'Alt+F4', role: 'quit' },
      ],
    },
    {
      label: 'Правка',
      submenu: [
        { label: 'Скасувати', role: 'undo' },
        { label: 'Повторити', role: 'redo' },
        { type: 'separator' },
        { label: 'Вирізати', role: 'cut' },
        { label: 'Копіювати', role: 'copy' },
        { label: 'Вставити', role: 'paste' },
        { label: 'Виділити все', role: 'selectAll' },
      ],
    },
    {
      label: 'Вигляд',
      submenu: [
        { label: 'Перезавантажити', role: 'reload' },
        { type: 'separator' },
        { label: 'Збільшити масштаб', role: 'zoomIn' },
        { label: 'Зменшити масштаб', role: 'zoomOut' },
        { label: 'Скинути масштаб (100%)', role: 'resetZoom' },
        { type: 'separator' },
        { label: 'На весь екран', role: 'togglefullscreen' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function attachContextMenu(win) {
  win.webContents.on('context-menu', (_event, params) => {
    const items = [];
    if (params.isEditable) {
      items.push(
        { label: 'Вирізати', role: 'cut', enabled: params.editFlags.canCut },
        { label: 'Копіювати', role: 'copy', enabled: params.editFlags.canCopy },
        { label: 'Вставити', role: 'paste', enabled: params.editFlags.canPaste },
        { type: 'separator' },
        { label: 'Виділити все', role: 'selectAll' }
      );
    } else if (params.selectionText && params.selectionText.trim().length > 0) {
      items.push({ label: 'Копіювати', role: 'copy' });
    }
    if (items.length > 0) {
      Menu.buildFromTemplate(items).popup({ window: win });
    }
  });
}

function createWindow() {
  const state = loadWindowState();
  const iconPath = path.join(
    __dirname,
    'assets',
    process.platform === 'win32' ? 'icon.ico' : 'icon.png'
  );

  mainWindow = new BrowserWindow({
    title: APP_TITLE,
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: 820,
    minHeight: 560,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: '#f4f6fa',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });

  if (state.isMaximized) {
    mainWindow.maximize();
  }

  // Block external popups cleanly
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  // Prevent accidental file drops from navigating away from the app
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (!targetUrl.startsWith(`${SCHEME}://${HOST}/`)) {
      event.preventDefault();
    }
  });

  attachContextMenu(mainWindow);

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });

  mainWindow.on('close', () => {
    saveWindowState(mainWindow);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(`${SCHEME}://${HOST}/index.html`).catch((err) => {
    dialog.showErrorBox(APP_TITLE, `Не вдалося відкрити додаток:\n${err.message}`);
  });
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  registerAppProtocol();
  setupOfflineSecurity();
  setupUkrainianMenu();
  createWindow();
});

app.on('window-all-closed', () => {
  app.quit();
});
